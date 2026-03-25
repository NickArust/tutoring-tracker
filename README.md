# Tutoring Tracker

Tutoring Tracker is a small local web app for private tutors who want a simple way to manage clients, log sessions, track payments, and review what each family still owes.

The project is built with Node.js, Express, EJS, and SQLite. It runs entirely on your machine and stores data in a local database file.

## What It Does

- Add clients with a default hourly rate
- Log tutoring sessions quickly
- Auto-calculate:
  - rate charged
  - total amount charged
  - amount owed
- Mark sessions paid or unpaid later
- Edit or delete sessions if you make a mistake
- Archive inactive clients without deleting their historical records
- View billing data in:
  - a dashboard
  - a session list
  - a calendar view
- Filter by:
  - month
  - custom date range
  - client
- Import past session data from spreadsheet exports

## Stack

- Node.js
- Express
- EJS
- SQLite

## Project Structure

- [server.js](server.js): app entry point
- [app.js](app.js): routes and application logic
- [db.js](db.js): SQLite setup and helpers
- [views](views): server-rendered pages
- [public/styles.css](public/styles.css): styling
- [scripts/import-csv.js](scripts/import-csv.js): CSV import utility
- `data/tutoring.db`: local database file created at runtime

## Requirements

See [requirements.txt](requirements.txt).

## Installation

```bash
npm install
```

## Run The App

```bash
npm start
```

Then open:

```text
http://localhost:3000
```

## Main Pages

### Dashboard

Use the dashboard to:

- see total charged, collected, and outstanding amounts
- filter by month or custom date range
- filter by client
- generate a screenshot-friendly client statement for payment reminders

### Calendar

Use the calendar page to:

- view sessions by day
- browse by month
- view multi-month ranges
- click directly into a session to edit it

### Sessions

Use the sessions page to:

- review session history
- mark a session paid or unpaid later
- edit a session
- delete a session

### Client Intake

Use the client page to:

- add a client
- archive a client when you stop tutoring them
- restore an archived client later

Archived clients are hidden from active client selectors, but their historical sessions stay in the database.

## Data Storage

All app data is stored locally in:

```text
data/tutoring.db
```

If you close the terminal or stop the app, your data remains saved. It will still be there the next time you run `npm start`.

## Import Existing Spreadsheet Data

You can import an existing CSV or tab-separated export like this:

```bash
npm run import:csv -- path/to/file.csv
```

Example:

```bash
npm run import:csv -- work_hours.csv
```

The importer currently understands these kinds of fields:

- client name
- session date
- hours/time worked
- rate
- amount charged
- paid status

It also supports header variations such as:

- `Name`
- `Client`
- `Time`
- `Hours`
- `Date`
- `Rate`
- `Amt Made`
- `Paid?`

If `amount charged` is missing, the importer computes it as:

```text
hours * rate
```

If a matching session already exists, the importer updates that record instead of blindly creating a duplicate.

## Sharing On GitHub

Recommended:

1. Keep `node_modules` out of GitHub
2. Keep your local database out of GitHub
3. Keep private CSV exports out of GitHub

This repo includes a `.gitignore` for that purpose.

If you want to use this project, clone the repo and run:

```bash
npm install
npm start
```

Then you will get you will get your own local `data/tutoring.db`.

## Notes

- This app is designed for local use, not multi-user cloud hosting
- It does not require Notion, Google Sheets, or an external database
- It is best for a single tutor managing their own records

## Future Ideas

- export invoices as PDF
- recurring student/session templates
- backup and restore from CSV
- charts for monthly income trends
- hosted deployment with authentication
