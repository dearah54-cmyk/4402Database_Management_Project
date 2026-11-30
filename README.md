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

Then open http://127.0.0.1:3000, which shows the Numbers. Sign in as any sample person to try a role: the sign-in page lists 35 of them, seven for each of the five roles.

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

**Without Node:** `db/biz-radar.sql` holds the whole sample database (every table, constraint and row) and loads into any PostgreSQL 18. It makes a role named `app_user` and uses three extensions that ship with PostgreSQL: `cube`, `earthdistance` and `pg_trgm`. The last five lines run the five test queries.

```
createdb bizradar
psql -d bizradar -f db/biz-radar.sql
psql -d bizradar -f db/queries/01_open_by_industry_group.sql
psql -d bizradar -f db/queries/02_addresses_in_both_datasets.sql
psql -d bizradar -f db/queries/03_near_the_old_state_capitol.sql
psql -d bizradar -f db/queries/04_seller_leads_by_stage.sql
psql -d bizradar -f db/queries/05_api_calls_per_developer.sql
```

## Where each graded part is

| The course asks for                 | Where it is                                                                                                                                                | See it with                              |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Description of the enterprise       | [docs/report.md](docs/report.md#1-description)                                                                                                             |                                          |
| E-R diagram                         | [docs/er/README.md](docs/er/README.md)                                                                                                                     |                                          |
| Relational schema                   | [docs/schema.md](docs/schema.md)                                                                                                                           |                                          |
| Database relations with constraints | [db/migrations/](db/migrations), one SQL file per change; all of it in one file, [db/biz-radar.sql](db/biz-radar.sql)                                      | `npm run dev` builds the database        |
| Data, and the scripts that made it  | The rows are in `db/biz-radar.sql`. [src/generate.ts](src/generate.ts) makes the made-up rows; [src/parish.ts](src/parish.ts) loads the parish's real ones | `npm run reset` builds it again          |
| Five test queries and their results | [db/queries/](db/queries), one SQL file each; results in [docs/queries.md](docs/queries.md)                                                                | `npm run queries`                        |
| Application user interfaces         | The website in [src/screens/](src/screens), the command line in [src/cli.ts](src/cli.ts); described with screenshots in [docs/screens.md](docs/screens.md) | `npm run dev`, then sign in as each role |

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
public/          the stylesheets and the font
docs/schema.md   the database diagram, drawn by npm test
docs/queries.md  the test queries and their results, written by npm test
src/screens/     one file per screen; src/screens.ts finds each file and mounts it
  numbers.tsx      the front page: / goes here
  api.tsx          the JSON API at /api, for other programs
  api-keys.tsx     where a developer makes and revokes keys
  curator.tsx      the curator's desk: approve, edit, close, merge, duplicates
  suggest.tsx      a contributor's new businesses and fixes
  my-business.tsx  an owner's claim, hours and services
  lead-lists.tsx   a seller's private lists, leads and notes
  businesses.tsx   the public search and each business's page
  sign-in.tsx      pick a sample person to sign in as
  sources.tsx      where the data comes from; the worked example to copy for a new screen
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
src/server.ts    npm run dev starts here: updates the database, then serves the site
src/app.tsx      the website: stylesheets, who is signed in, and every screen mounted
src/screens.ts   finds the files in src/screens/ and fills the menu
src/page.tsx     the frame around every screen: title, menu, search box
src/list.tsx     the search box and the pages of a long list
src/migrate.ts   applies db/migrations/ and loads db/sample/
src/reset.ts     npm run reset
src/schema.ts    draws docs/schema.md
src/queries.ts   npm run queries; also writes docs/queries.md
src/dump.ts      npm run dump
src/participation.ts  npm run report
test/            what npm test runs
```

Working on the project? Start with [how we work](CONTRIBUTING.md).

<details>
<summary><b>Stuck?</b></summary>

- **git asks for a password:** the repo is private. Install [GitHub CLI](https://cli.github.com) and run `gh auth login`, or use [GitHub Desktop](https://desktop.github.com).
- **PowerShell blocks npm (Windows):** use Command Prompt, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
- **"The database is open in another program":** stop `npm run dev` first. If nothing is running, delete `data/pglite.lock`.
- **Port 3000 is busy:** run `PORT=3001 npm run dev`. On Windows, first run `set PORT=3001` (Command Prompt) or `$env:PORT='3001'` (PowerShell), then `npm run dev`.
- **A real PostgreSQL server:** create a database, then set `DATABASE_URL` the same way as `PORT`, such as `postgres://localhost:5432/bizradar`. Tests never touch it.

</details>

Data from [Open Data BR](https://data.brla.gov), City of Baton Rouge and Parish of East Baton Rouge.
