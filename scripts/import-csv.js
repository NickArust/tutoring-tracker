const fs = require("fs");
const path = require("path");
const { get, initDb, run } = require("../db");

const HEADER_ALIASES = {
  clientName: ["client", "client_name", "name", "student", "student_name"],
  sessionDate: ["date", "session_date", "tutored_on"],
  hours: ["hours", "duration", "amount_of_time", "time", "length", "work_hours"],
  hourlyRate: ["rate", "hourly_rate", "rate_charged"],
  paid: ["paid", "has_paid", "paid_already", "payment_status", "paid_"],
  amountCharged: ["amount_charged", "total", "total_amount", "charge", "amt_made"],
};

function normalizeHeader(header) {
  return String(header || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseDelimitedLine(line, delimiter) {
  const values = [];
  let current = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    const nextCharacter = line[index + 1];

    if (character === '"') {
      if (inQuotes && nextCharacter === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (character === delimiter && !inQuotes) {
      values.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }

  values.push(current.trim());
  return values.map((value) => value.replace(/^"(.*)"$/, "$1").trim());
}

function parseCsv(content) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) {
    throw new Error("CSV file is empty.");
  }

  const delimiter = lines[0].includes("\t") ? "\t" : ",";
  const headers = parseDelimitedLine(lines[0], delimiter).map((header) => normalizeHeader(header));
  const rows = lines.slice(1).map((line) => {
    const values = parseDelimitedLine(line, delimiter);
    const row = {};

    headers.forEach((header, index) => {
      row[header] = values[index] || "";
    });

    return row;
  });

  return { headers, rows };
}

function resolveField(row, fieldName) {
  const aliases = HEADER_ALIASES[fieldName];
  const key = aliases.find((alias) => Object.prototype.hasOwnProperty.call(row, alias));
  return key ? row[key] : "";
}

function normalizePaid(value) {
  const normalized = String(value || "").trim().toLowerCase();

  if (["1", "true", "yes", "y", "paid", "already paid"].includes(normalized)) {
    return 1;
  }

  if (["0", "false", "no", "n", "unpaid", "not paid", "not paid yet", ""].includes(normalized)) {
    return 0;
  }

  throw new Error(`Unrecognized paid value: ${value}`);
}

function normalizeDate(value) {
  const trimmed = String(value || "").trim();

  if (!trimmed) {
    throw new Error("Missing session date.");
  }

  const date = new Date(trimmed);

  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid session date: ${value}`);
  }

  return date.toISOString().slice(0, 10);
}

async function getOrCreateClient(name, hourlyRate) {
  let client = await get(
    `SELECT id, name, hourly_rate AS hourlyRate
     FROM clients
     WHERE LOWER(name) = LOWER(?)`,
    [name]
  );

  if (!client) {
    const result = await run(
      `INSERT INTO clients (name, hourly_rate, active)
       VALUES (?, ?, 1)`,
      [name, hourlyRate]
    );

    client = await get(
      `SELECT id, name, hourly_rate AS hourlyRate
       FROM clients
       WHERE id = ?`,
      [result.id]
    );
  } else if (Number(client.hourlyRate) !== Number(hourlyRate)) {
    await run(
      `UPDATE clients
       SET hourly_rate = ?, active = 1
       WHERE id = ?`,
      [hourlyRate, client.id]
    );

    client.hourlyRate = hourlyRate;
  } else {
    await run(
      `UPDATE clients
       SET active = 1
       WHERE id = ?`,
      [client.id]
    );
  }

  return client;
}

async function importRow(row, index) {
  const clientName = resolveField(row, "clientName");
  const sessionDate = normalizeDate(resolveField(row, "sessionDate"));
  const hours = Number.parseFloat(resolveField(row, "hours"));
  const hourlyRate = Number.parseFloat(resolveField(row, "hourlyRate"));
  const paid = normalizePaid(resolveField(row, "paid"));
  const explicitAmountCharged = resolveField(row, "amountCharged");

  if (!clientName) {
    throw new Error(`Row ${index}: missing client name.`);
  }

  if (Number.isNaN(hours) || hours <= 0) {
    throw new Error(`Row ${index}: invalid hours value.`);
  }

  if (Number.isNaN(hourlyRate) || hourlyRate < 0) {
    throw new Error(`Row ${index}: invalid hourly rate.`);
  }

  const client = await getOrCreateClient(clientName, hourlyRate);
  const amountCharged = explicitAmountCharged
    ? Number.parseFloat(explicitAmountCharged)
    : Number((hours * hourlyRate).toFixed(2));

  if (Number.isNaN(amountCharged) || amountCharged < 0) {
    throw new Error(`Row ${index}: invalid amount charged.`);
  }

  const amountOwed = paid ? 0 : amountCharged;

  const existingSession = await get(
    `SELECT id
     FROM sessions
     WHERE client_id = ?
       AND session_date = ?
       AND hours = ?
       AND hourly_rate = ?
       AND amount_charged = ?`,
    [client.id, sessionDate, hours, hourlyRate, amountCharged]
  );

  if (existingSession) {
    await run(
      `UPDATE sessions
       SET paid = ?, amount_owed = ?
       WHERE id = ?`,
      [paid, amountOwed, existingSession.id]
    );
    return "updated";
  }

  await run(
    `INSERT INTO sessions (
      client_id,
      session_date,
      hours,
      hourly_rate,
      amount_charged,
      paid,
      amount_owed
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [client.id, sessionDate, hours, hourlyRate, amountCharged, paid, amountOwed]
  );

  return "inserted";
}

async function main() {
  const fileArg = process.argv[2];

  if (!fileArg) {
    console.error("Usage: npm run import:csv -- path/to/file.csv");
    process.exit(1);
  }

  const filePath = path.resolve(process.cwd(), fileArg);

  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exit(1);
  }

  const content = fs.readFileSync(filePath, "utf8");
  const { rows } = parseCsv(content);

  await initDb();

  let inserted = 0;
  let updated = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const result = await importRow(rows[index], index + 2);
    if (result === "inserted") {
      inserted += 1;
    } else {
      updated += 1;
    }
  }

  console.log(`Imported ${rows.length} row(s): ${inserted} inserted, ${updated} updated.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
