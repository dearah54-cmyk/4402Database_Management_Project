# Biz-Radar

Every business in East Baton Rouge Parish, in one searchable database. Our CSC 4402 group project.

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/dearah54-cmyk/4402Database_Management_Project?quickstart=1)

## Run it

**In your browser:** click the button above. The app opens by itself, with nothing to install.

**On your computer**, with [Node.js 24.2+](https://nodejs.org) and [Git](https://git-scm.com/downloads):

```sh
git clone https://github.com/dearah54-cmyk/4402Database_Management_Project.git
cd 4402Database_Management_Project
npm run dev
```

Then open http://127.0.0.1:3000, which shows the Numbers. Sign in as any of the five sample people to try each role.

| Command                    | What it does                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run dev`              | Installs, updates the database, serves the site, restarts when you save a file in `src/`       |
| `npm test`                 | Formats your files, redraws the database diagram, checks types, runs every test                |
| `npm run reset`            | Wipes your local database and builds it again                                                  |
| `npm run import`           | Loads the full parish data, about 95,000 businesses. Needs the internet, takes about 2 minutes |
| `npm run cli -- <command>` | The command line. `search cafe --zip 708` finds businesses; with no command it prints help     |
| `npm run queries`          | Prints the test queries and what they return on the sample rows                                |
| `npm run report`           | Writes `docs/participation.md`, who did what, from the git history                             |
| `npm run dump`             | Writes `db/biz-radar.sql`: every table, constraint and sample row in one PostgreSQL file       |

Stop `npm run dev` before `npm run import` or `npm run cli`: the database opens for one program at a time.

**Without Node:** `db/biz-radar.sql` holds the whole sample database (every table, constraint and row) and loads into any PostgreSQL 18:

```
createdb bizradar
psql -d bizradar -f db/biz-radar.sql
psql -d bizradar -f db/queries/01_open_by_industry_group.sql
```

## Your lane

| Lane             | Start here                                 |
| ---------------- | ------------------------------------------ |
| 2 Database       | [docs/er/README.md](docs/er/README.md)     |
| 3 Data           | [db/sample/README.md](db/sample/README.md) |
| 4 Screens        | [docs/screens.md](docs/screens.md)         |
| 5 API and report | [docs/report.md](docs/report.md)           |

Each file has **Decide** items. Settle them with the group, then [hand in your change](CONTRIBUTING.md#new-to-git).

## How it fits together

```mermaid
flowchart LR
  B[Browser] --> S["Screens<br/>src/screens/"]
  X["Other programs<br/>key in a header"] --> A["API<br/>src/screens/api.tsx"]
  C["Command line<br/>src/cli.ts"] --> Q
  S --> Q["query()<br/>src/db.ts"]
  A --> Q
  O["Parish open data<br/>data.brla.gov"] -->|npm run import| C
  Q --> P[("PGlite: PostgreSQL inside Node<br/>data/pglite")]
  Q -.->|if DATABASE_URL is set| G[("PostgreSQL 18 server")]
  M["Migrations<br/>db/migrations/"] -->|applied when the app starts| P
  D["Sample rows<br/>db/sample/ and src/generate.ts"] -->|loaded into a new database| P
```

```text
db/migrations/   the schema: one numbered SQL file per change
db/sample/       sample rows a new database loads (tests don't)
db/biz-radar.sql the whole sample database in one file, made by npm run dump
db/queries/      the test queries: one SQL file each, run by npm test
db/metrics/      the numbers on the front page: one SQL file each, drawn by src/chart.tsx
docs/schema.md   the database diagram, drawn by npm test
docs/queries.md  the test queries and their results, written by npm test
src/screens/     one file per screen; it mounts itself; copy sources.tsx
  numbers.tsx      the front page: / goes here
  api.tsx          the JSON API at /api, for other programs
  api-keys.tsx     where a developer makes and revokes keys
  curator.tsx      the curator's desk: approve, edit, close, merge, duplicates
  suggest.tsx      a contributor's new businesses and fixes
  my-business.tsx  an owner's claim, hours and services
  lead-lists.tsx   a seller's private lists, leads and notes
src/account.tsx  who is signed in, and only('seller') to guard a screen
src/metrics.ts   reads db/metrics/ and runs each query
src/chart.tsx    draws a metric as a line, bars, tiles, a table or a map
src/search.ts    the one business search that the site, the API and the command line share
src/parish.ts    cleans the parish datasets and saves them (the sample CSVs and the full download)
src/import.ts    downloads the full parish data; npm run import runs it
src/generate.ts  makes the made-up rows: people, suggestions, claims, leads, keys, API calls
src/cli.ts       the command line: import, search, queries
src/keys.ts      makes API keys and hashes them
src/business-fields.tsx  the business fields people may suggest or edit, shared by two screens
src/db.ts        query(), the same on PGlite and PostgreSQL
test/            what npm test runs
```

Next: [how we work](CONTRIBUTING.md).

<details>
<summary><b>Stuck?</b></summary>

- **git asks for a password:** the repo is private. Install [GitHub CLI](https://cli.github.com) and run `gh auth login`, or use [GitHub Desktop](https://desktop.github.com).
- **PowerShell blocks npm (Windows):** use Command Prompt, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
- **"The database is open in another program":** stop `npm run dev` first. If nothing is running, delete `data/pglite.lock`.
- **Port 3000 is busy:** run `PORT=3001 npm run dev`. On Windows, first run `set PORT=3001` (Command Prompt) or `$env:PORT='3001'` (PowerShell), then `npm run dev`.
- **A real PostgreSQL server:** create a database, then set `DATABASE_URL` the same way as `PORT`, such as `postgres://localhost:5432/bizradar`. Tests never touch it.

</details>

Data from [Open Data BR](https://data.brla.gov), City of Baton Rouge and Parish of East Baton Rouge.
