const fs = require("fs");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();

const dataDir = path.join(__dirname, "data");
const dbPath = path.join(dataDir, "tutoring.db");

fs.mkdirSync(dataDir, { recursive: true });

const db = new sqlite3.Database(dbPath);

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(error) {
      if (error) {
        reject(error);
        return;
      }

      resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (error, row) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (error, rows) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(rows);
    });
  });
}

async function initDb() {
  await run(`
    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      hourly_rate REAL NOT NULL CHECK(hourly_rate >= 0),
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const clientColumns = await all(`PRAGMA table_info(clients)`);
  const hasActiveColumn = clientColumns.some((column) => column.name === "active");

  if (!hasActiveColumn) {
    await run(
      `ALTER TABLE clients
       ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1))`
    );
  }

  await run(`
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      session_date TEXT NOT NULL,
      hours REAL NOT NULL CHECK(hours > 0),
      hourly_rate REAL NOT NULL CHECK(hourly_rate >= 0),
      amount_charged REAL NOT NULL CHECK(amount_charged >= 0),
      paid INTEGER NOT NULL CHECK(paid IN (0, 1)),
      amount_owed REAL NOT NULL CHECK(amount_owed >= 0),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id)
    )
  `);
}

module.exports = {
  all,
  dbPath,
  get,
  initDb,
  run,
};
