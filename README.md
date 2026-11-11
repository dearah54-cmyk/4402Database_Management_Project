# Biz-Radar

Biz-Radar is a searchable database of every business registered in East Baton Rouge Parish. It loads the parish's open business data, finds duplicates, and gives curators, contributors, business owners, sellers and developers their own screens. It is our group project for CSC 4402.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer and git. Nothing else to run the app: the database is [PGlite](https://pglite.dev), a full PostgreSQL 18 that runs inside Node.

While the repo is private, git needs you signed in to GitHub (your password won't work). Install [GitHub CLI](https://cli.github.com), run `gh auth login` and choose HTTPS, or clone with [GitHub Desktop](https://desktop.github.com).

```sh
git clone https://github.com/dearah54-cmyk/4402Database_Management_Project.git
cd 4402Database_Management_Project
npm install
npm run setup
npm run dev
```

Then open http://localhost:3000.

On Windows, run these in Command Prompt. PowerShell blocks `npm` until you run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

| Command | What it does |
| --- | --- |
| `npm run setup` | Builds your local database in `data/pglite` from the migrations |
| `npm run dev` | Starts the website and restarts it when you save a file |
| `npm test` | Runs every test |
| `npm run check` | Checks the TypeScript types |
| `npm run reset` | Deletes your local database and builds it again |

Only one program at a time can open the PGlite files, so stop `npm run dev` before you run `setup`, `reset` or any other script that uses the database. If you forget, the script stops with "The database is open in another program". If nothing is running, delete `data/pglite.lock`.

To use a real PostgreSQL server instead, create a database there and set `DATABASE_URL` to it, for example `DATABASE_URL=postgres://localhost:5432/bizradar npm run setup` on macOS or Linux.

`npm test` never touches `DATABASE_URL`. It runs on a throwaway PGlite database, or on `TEST_DATABASE_URL` if you set it, which it wipes first. CI runs every test on PGlite (Linux and Windows) and on PostgreSQL 18.

## Where things are

| Path | What's there |
| --- | --- |
| `db/migrations/` | The schema: numbered SQL files, applied in order |
| `src/db.ts` | The `query` function every screen uses, for PGlite and PostgreSQL |
| `src/migrate.ts` | Applies the migrations that haven't run yet |
| `src/app.tsx` | The website: every screen is mounted here |
| `src/screens/` | One file per screen; `sources.tsx` is the worked example to copy |
| `src/page.tsx`, `public/style.css` | The frame and styles every screen shares |
| `test/` | The tests `npm test` runs |

Before you change anything, read [CONTRIBUTING.md](CONTRIBUTING.md). Coding agents get the same rules from [AGENTS.md](AGENTS.md).

## Data

Business records come from [Open Data BR](https://data.brla.gov), published by the City of Baton Rouge and Parish of East Baton Rouge.
