const path = require("path");
const express = require("express");
const { all, get, run } = require("./db");

function toMoney(value) {
  return Number.parseFloat(value || 0).toFixed(2);
}

function monthBounds(value) {
  if (!value) {
    const now = new Date();
    const year = now.getFullYear();
    const month = `${now.getMonth() + 1}`.padStart(2, "0");
    value = `${year}-${month}`;
  }

  const [year, month] = value.split("-");
  const start = `${year}-${month}-01`;
  const endDate = new Date(Number(year), Number(month), 0);
  const end = `${year}-${month}-${`${endDate.getDate()}`.padStart(2, "0")}`;
  return { month: value, start, end };
}

function isValidDateInput(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
}

function describeRange(start, end, month) {
  if (start && end) {
    return `${start} to ${end}`;
  }

  return month;
}

function isAllTimeFilterEnabled(value) {
  return value === "1" || value === "true";
}

function resolveDateRange(query) {
  const monthInfo = monthBounds(query.month);
  const startDate = isValidDateInput(query.startDate) ? query.startDate : "";
  const endDate = isValidDateInput(query.endDate) ? query.endDate : "";
  const allTime = isAllTimeFilterEnabled(query.allTime);

  if (allTime) {
    return {
      month: monthInfo.month,
      start: "0000-01-01",
      end: "9999-12-31",
      startDate: "",
      endDate: "",
      label: "all time",
      usingCustomRange: false,
      allTime: true,
    };
  }

  if (startDate && endDate && startDate <= endDate) {
    return {
      month: monthInfo.month,
      start: startDate,
      end: endDate,
      startDate,
      endDate,
      label: describeRange(startDate, endDate, monthInfo.month),
      usingCustomRange: true,
      allTime: false,
    };
  }

  return {
    month: monthInfo.month,
    start: monthInfo.start,
    end: monthInfo.end,
    startDate: "",
    endDate: "",
    label: describeRange("", "", monthInfo.month),
    usingCustomRange: false,
    allTime: false,
  };
}

function buildDashboardReturnPath({ month, startDate = "", endDate = "", clientId = null, allTime = false }) {
  const params = new URLSearchParams({ month });

  if (allTime) {
    params.set("allTime", "1");
  }

  if (startDate) {
    params.set("startDate", startDate);
  }

  if (endDate) {
    params.set("endDate", endDate);
  }

  if (clientId) {
    params.set("clientId", String(clientId));
  }

  return `/dashboard?${params.toString()}`;
}

function formatDateInput(date) {
  return date.toISOString().slice(0, 10);
}

function buildDashboardPresets(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentMonth = `${today.getFullYear()}-${`${today.getMonth() + 1}`.padStart(2, "0")}`;
  const lastMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const lastMonth = `${lastMonthDate.getFullYear()}-${`${lastMonthDate.getMonth() + 1}`.padStart(2, "0")}`;
  const last30Start = new Date(today);
  last30Start.setDate(last30Start.getDate() - 29);

  return {
    thisMonth: { month: currentMonth, startDate: "", endDate: "", label: "This month" },
    lastMonth: { month: lastMonth, startDate: "", endDate: "", label: "Last month" },
    last30Days: {
      month: currentMonth,
      startDate: formatDateInput(last30Start),
      endDate: formatDateInput(today),
      label: "Last 30 days",
    },
    yearToDate: {
      month: currentMonth,
      startDate: `${today.getFullYear()}-01-01`,
      endDate: formatDateInput(today),
      label: "Year to date",
    },
    allTime: {
      month: currentMonth,
      startDate: "",
      endDate: "",
      allTime: true,
      label: "All time",
    },
  };
}

function shiftMonth(monthValue, offset) {
  const [year, month] = monthValue.split("-").map(Number);
  const date = new Date(year, month - 1 + offset, 1);
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}`;
}

function monthsBetween(startDate, endDate) {
  const [startYear, startMonth] = startDate.slice(0, 7).split("-").map(Number);
  const [endYear, endMonth] = endDate.slice(0, 7).split("-").map(Number);
  const months = [];
  let cursor = new Date(startYear, startMonth - 1, 1);
  const end = new Date(endYear, endMonth - 1, 1);

  while (cursor <= end) {
    months.push(`${cursor.getFullYear()}-${`${cursor.getMonth() + 1}`.padStart(2, "0")}`);
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  }

  return months;
}

function buildCalendar(monthValue, sessions) {
  const [year, month] = monthValue.split("-").map(Number);
  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const startOffset = firstDay.getDay();
  const sessionsByDate = new Map();

  for (const session of sessions) {
    if (!sessionsByDate.has(session.sessionDate)) {
      sessionsByDate.set(session.sessionDate, []);
    }
    sessionsByDate.get(session.sessionDate).push(session);
  }

  const cells = [];

  for (let index = 0; index < startOffset; index += 1) {
    cells.push(null);
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${monthValue}-${`${day}`.padStart(2, "0")}`;
    cells.push({
      day,
      date,
      sessions: sessionsByDate.get(date) || [],
    });
  }

  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  const weeks = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }

  return weeks;
}

async function loadClients({ includeInactive = false } = {}) {
  const activeFilter = includeInactive ? "" : "WHERE active = 1";

  return all(
    `SELECT id, name, hourly_rate AS hourlyRate, active
     FROM clients
     ${activeFilter}
     ORDER BY LOWER(name) ASC`
  );
}

async function loadSessions({ start, end, clientId = null }) {
  const params = [start, end];
  let clientFilter = "";

  if (clientId) {
    clientFilter = "AND s.client_id = ?";
    params.push(clientId);
  }

  return all(
    `SELECT
       s.id,
       s.session_date AS sessionDate,
       s.hours,
       s.hourly_rate AS hourlyRate,
       s.amount_charged AS amountCharged,
       s.amount_owed AS amountOwed,
       s.paid,
       c.id AS clientId,
       c.name AS clientName
     FROM sessions s
     JOIN clients c ON c.id = s.client_id
     WHERE s.session_date BETWEEN ? AND ?
       ${clientFilter}
     ORDER BY s.session_date DESC, s.id DESC`,
    params
  );
}

function createApp() {
  const app = express();

  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "views"));

  app.use(express.urlencoded({ extended: false }));
  app.use(express.static(path.join(__dirname, "public")));

  app.get("/", (req, res) => {
    res.redirect("/dashboard");
  });

  app.get("/clients", async (req, res, next) => {
    try {
      const clients = await loadClients({ includeInactive: true });
      res.render("clients", {
        activeClients: clients.filter((client) => client.active === 1),
        inactiveClients: clients.filter((client) => client.active === 0),
        form: { name: "", hourlyRate: "" },
        success: req.query.success,
        error: req.query.error,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/clients", async (req, res) => {
    const name = (req.body.name || "").trim();
    const hourlyRate = Number.parseFloat(req.body.hourlyRate);

    if (!name || Number.isNaN(hourlyRate) || hourlyRate < 0) {
      res.redirect("/clients?error=Please+enter+a+valid+name+and+hourly+rate.");
      return;
    }

    try {
      await run(
        `INSERT INTO clients (name, hourly_rate)
         VALUES (?, ?)`,
        [name, hourlyRate]
      );
      res.redirect("/clients?success=Client+added.");
    } catch (error) {
      const message =
        error.code === "SQLITE_CONSTRAINT"
          ? "That client already exists."
          : "Unable to save the client.";
      res.redirect(`/clients?error=${encodeURIComponent(message)}`);
    }
  });

  app.post("/clients/:id/archive", async (req, res, next) => {
    const clientId = Number.parseInt(req.params.id, 10);
    const active = req.body.active === "1" ? 1 : 0;

    if (!clientId) {
      res.redirect("/clients?error=Invalid+client.");
      return;
    }

    try {
      const client = await get(
        `SELECT id
         FROM clients
         WHERE id = ?`,
        [clientId]
      );

      if (!client) {
        res.redirect("/clients?error=Client+not+found.");
        return;
      }

      await run(
        `UPDATE clients
         SET active = ?
         WHERE id = ?`,
        [active, clientId]
      );

      const message = active ? "Client restored." : "Client removed from active list.";
      res.redirect(`/clients?success=${encodeURIComponent(message)}`);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/clients", async (req, res, next) => {
    try {
      const clients = await loadClients();
      res.json(clients);
    } catch (error) {
      next(error);
    }
  });

  app.get("/sessions/new", async (req, res, next) => {
    try {
      const clients = await loadClients();
      res.render("sessions", {
        clients,
        defaults: {
          sessionDate: new Date().toISOString().slice(0, 10),
          hours: "1",
        },
        success: req.query.success,
        error: req.query.error,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/sessions", async (req, res, next) => {
    const clientId = req.query.clientId ? Number.parseInt(req.query.clientId, 10) : null;
    const range = resolveDateRange(req.query);

    try {
      const clients = await loadClients();
      const sessions = await loadSessions({
        start: range.start,
        end: range.end,
        clientId,
      });

      res.render("session-history", {
        clients,
        sessions,
        month: range.month,
        rangeLabel: range.label,
        startDate: range.startDate,
        endDate: range.endDate,
        selectedClientId: clientId,
        success: req.query.success,
        error: req.query.error,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/calendar", async (req, res, next) => {
    const clientId = req.query.clientId ? Number.parseInt(req.query.clientId, 10) : null;
    const range = resolveDateRange(req.query);

    try {
      const clients = await loadClients();
      const sessions = await loadSessions({
        start: range.start,
        end: range.end,
        clientId,
      });
      const calendarMonths = (range.usingCustomRange
        ? monthsBetween(range.start, range.end)
        : [range.month]
      ).map((monthValue) => ({
        month: monthValue,
        weeks: buildCalendar(
          monthValue,
          sessions.filter(
            (session) => session.sessionDate >= `${monthValue}-01` && session.sessionDate <= `${monthValue}-31`
          )
        ),
      }));

      res.render("calendar", {
        calendarMonths,
        clients,
        month: range.month,
        rangeLabel: range.label,
        startDate: range.startDate,
        endDate: range.endDate,
        nextMonth: shiftMonth(range.month, 1),
        previousMonth: shiftMonth(range.month, -1),
        usingCustomRange: range.usingCustomRange,
        selectedClientId: clientId,
        success: req.query.success,
        error: req.query.error,
        toMoney,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/sessions/:id/edit", async (req, res, next) => {
    const sessionId = Number.parseInt(req.params.id, 10);

    if (!sessionId) {
      res.redirect("/sessions?error=Invalid+session.");
      return;
    }

    try {
      const clients = await loadClients({ includeInactive: true });
      const session = await get(
        `SELECT
           s.id,
           s.client_id AS clientId,
           s.session_date AS sessionDate,
           s.hours,
           s.hourly_rate AS hourlyRate,
           s.amount_charged AS amountCharged,
           s.amount_owed AS amountOwed,
           s.paid
         FROM sessions s
         WHERE s.id = ?`,
        [sessionId]
      );

      if (!session) {
        res.redirect("/sessions?error=Session+not+found.");
        return;
      }

      res.render("session-edit", {
        clients,
        session,
        success: req.query.success,
        error: req.query.error,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/sessions", async (req, res, next) => {
    const clientId = Number.parseInt(req.body.clientId, 10);
    const sessionDate = req.body.sessionDate;
    const hours = Number.parseFloat(req.body.hours);
    const paid = req.body.paid === "1" ? 1 : 0;

    if (!clientId || !sessionDate || Number.isNaN(hours) || hours <= 0) {
      res.redirect("/sessions/new?error=Please+complete+all+fields+with+valid+values.");
      return;
    }

    try {
      const client = await get(
        `SELECT id, hourly_rate AS hourlyRate, name
         FROM clients
         WHERE id = ?`,
        [clientId]
      );

      if (!client) {
        res.redirect("/sessions/new?error=Choose+a+valid+client.");
        return;
      }

      const amountCharged = Number((client.hourlyRate * hours).toFixed(2));
      const amountOwed = paid ? 0 : amountCharged;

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
        [
          clientId,
          sessionDate,
          hours,
          client.hourlyRate,
          amountCharged,
          paid,
          amountOwed,
        ]
      );

      res.redirect("/sessions/new?success=Tutoring+session+saved.");
    } catch (error) {
      next(error);
    }
  });

  app.post("/sessions/:id/payment", async (req, res, next) => {
    const sessionId = Number.parseInt(req.params.id, 10);
    const paid = req.body.paid === "1" ? 1 : 0;
    const returnTo = (req.body.returnTo || "/sessions").startsWith("/")
      ? req.body.returnTo
      : "/sessions";

    if (!sessionId) {
      res.redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}success=Invalid+session.`);
      return;
    }

    try {
      const session = await get(
        `SELECT id, amount_charged AS amountCharged
         FROM sessions
         WHERE id = ?`,
        [sessionId]
      );

      if (!session) {
        res.redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}success=Session+not+found.`);
        return;
      }

      await run(
        `UPDATE sessions
         SET paid = ?, amount_owed = ?
         WHERE id = ?`,
        [paid, paid ? 0 : session.amountCharged, sessionId]
      );

      const message = paid ? "Session marked paid." : "Session marked unpaid.";
      res.redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}success=${encodeURIComponent(message)}`);
    } catch (error) {
      next(error);
    }
  });

  app.post("/dashboard/mark-range-paid", async (req, res, next) => {
    const clientId = Number.parseInt(req.body.clientId, 10);
    const range = resolveDateRange(req.body);
    const returnTo = buildDashboardReturnPath({
      month: range.month,
      startDate: range.startDate,
      endDate: range.endDate,
      clientId,
      allTime: range.allTime,
    });

    if (!clientId) {
      res.redirect(`${returnTo}&error=Choose+a+client+first.`);
      return;
    }

    try {
      const client = await get(
        `SELECT id, name
         FROM clients
         WHERE id = ?`,
        [clientId]
      );

      if (!client) {
        res.redirect(`${returnTo}&error=Client+not+found.`);
        return;
      }

      const result = await run(
        `UPDATE sessions
         SET paid = 1,
             amount_owed = 0
         WHERE client_id = ?
           AND session_date BETWEEN ? AND ?
           AND paid = 0`,
        [clientId, range.start, range.end]
      );

      if (!result.changes) {
        res.redirect(`${returnTo}&error=No+unpaid+sessions+found+in+this+range.`);
        return;
      }

      const message = `${result.changes} session${result.changes === 1 ? "" : "s"} marked paid.`;
      res.redirect(`${returnTo}&success=${encodeURIComponent(message)}`);
    } catch (error) {
      next(error);
    }
  });

  app.post("/sessions/:id/edit", async (req, res, next) => {
    const sessionId = Number.parseInt(req.params.id, 10);
    const clientId = Number.parseInt(req.body.clientId, 10);
    const sessionDate = req.body.sessionDate;
    const hours = Number.parseFloat(req.body.hours);
    const hourlyRate = Number.parseFloat(req.body.hourlyRate);
    const paid = req.body.paid === "1" ? 1 : 0;

    if (
      !sessionId ||
      !clientId ||
      !sessionDate ||
      Number.isNaN(hours) ||
      hours <= 0 ||
      Number.isNaN(hourlyRate) ||
      hourlyRate < 0
    ) {
      res.redirect(`/sessions/${req.params.id}/edit?error=Please+enter+valid+values.`);
      return;
    }

    try {
      const client = await get(
        `SELECT id
         FROM clients
         WHERE id = ?`,
        [clientId]
      );

      if (!client) {
        res.redirect(`/sessions/${req.params.id}/edit?error=Choose+a+valid+client.`);
        return;
      }

      const amountCharged = Number((hours * hourlyRate).toFixed(2));
      const amountOwed = paid ? 0 : amountCharged;

      await run(
        `UPDATE sessions
         SET client_id = ?,
             session_date = ?,
             hours = ?,
             hourly_rate = ?,
             amount_charged = ?,
             paid = ?,
             amount_owed = ?
         WHERE id = ?`,
        [clientId, sessionDate, hours, hourlyRate, amountCharged, paid, amountOwed, sessionId]
      );

      res.redirect("/sessions?success=Session+updated.");
    } catch (error) {
      next(error);
    }
  });

  app.post("/sessions/:id/delete", async (req, res, next) => {
    const sessionId = Number.parseInt(req.params.id, 10);

    if (!sessionId) {
      res.redirect("/sessions?error=Invalid+session.");
      return;
    }

    try {
      await run(
        `DELETE FROM sessions
         WHERE id = ?`,
        [sessionId]
      );

      res.redirect("/sessions?success=Session+deleted.");
    } catch (error) {
      next(error);
    }
  });

  app.get("/dashboard", async (req, res, next) => {
    const clientId = req.query.clientId ? Number.parseInt(req.query.clientId, 10) : null;
    const range = resolveDateRange(req.query);

    try {
      const clients = await loadClients();
      const summary = await get(
        `SELECT
           COALESCE(SUM(amount_charged), 0) AS totalCharged,
           COALESCE(SUM(amount_owed), 0) AS totalOutstanding,
           COALESCE(SUM(CASE WHEN paid = 1 THEN amount_charged ELSE 0 END), 0) AS totalCollected,
           COALESCE(SUM(hours), 0) AS totalHours
       FROM sessions
       WHERE session_date BETWEEN ? AND ?`,
        [range.start, range.end]
      );

      const allTimeOutstanding = await get(
        `SELECT
           COALESCE(SUM(amount_owed), 0) AS totalOutstanding
         FROM sessions`
      );

      const balances = await all(
        `SELECT
           c.id,
           c.name,
           c.active,
           COALESCE(SUM(s.amount_owed), 0) AS totalOwed,
           COALESCE(SUM(s.amount_charged), 0) AS totalCharged,
           COALESCE(SUM(s.hours), 0) AS totalHours
         FROM clients c
         LEFT JOIN sessions s
           ON s.client_id = c.id
           AND s.session_date BETWEEN ? AND ?
         WHERE c.active = 1
            OR EXISTS (
              SELECT 1
              FROM sessions sx
              WHERE sx.client_id = c.id
                AND sx.session_date BETWEEN ? AND ?
            )
         GROUP BY c.id, c.name
         ORDER BY LOWER(c.name) ASC`,
        [range.start, range.end, range.start, range.end]
      );

      const outstandingClients = balances
        .filter((balance) => Number(balance.totalOwed) > 0)
        .sort((left, right) => Number(right.totalOwed) - Number(left.totalOwed))
        .slice(0, 8);

      let selectedClient = null;
      let clientSessions = [];

      if (clientId) {
        selectedClient = await get(
            `SELECT id, name, hourly_rate AS hourlyRate
           FROM clients
           WHERE id = ?`,
          [clientId]
        );

        if (selectedClient) {
          clientSessions = await loadSessions({
            start: range.start,
            end: range.end,
            clientId,
          });
        }
      }

      const selectedClientTotals = clientSessions.reduce(
        (accumulator, session) => {
          accumulator.totalHours += session.hours;
          accumulator.totalCharged += session.amountCharged;
          accumulator.totalOwed += session.amountOwed;
          return accumulator;
        },
        { totalHours: 0, totalCharged: 0, totalOwed: 0 }
      );
      const unpaidClientSessionCount = clientSessions.filter((session) => !session.paid).length;

      res.render("dashboard", {
        allTimeOutstanding,
        balances,
        clients,
        dashboardPresets: buildDashboardPresets(),
        outstandingClients,
        success: req.query.success,
        month: range.month,
        rangeLabel: range.label,
        allTime: range.allTime,
        startDate: range.startDate,
        endDate: range.endDate,
        error: req.query.error,
        selectedClient,
        selectedClientTotals,
        clientSessions,
        summary,
        toMoney,
        unpaidClientSessionCount,
      });
    } catch (error) {
      next(error);
    }
  });

  app.use((error, req, res, next) => {
    console.error(error);
    res.status(500).render("error", { error });
  });

  return app;
}

module.exports = { createApp };
