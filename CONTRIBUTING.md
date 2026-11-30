# How we work

## Your lane

| Lane             | Start here                                 |
| ---------------- | ------------------------------------------ |
| 2 Database       | [docs/er/README.md](docs/er/README.md)     |
| 3 Data           | [db/sample/README.md](db/sample/README.md) |
| 4 Screens        | [docs/screens.md](docs/screens.md)         |
| 5 API and report | [docs/report.md](docs/report.md)           |

Each file has **Decide** items. Settle them with the group, then [hand in your change](#new-to-git).

## New to git?

Two ways to hand in a change without typing git commands:

- **Ask your coding agent to hand it in.** [AGENTS.md](AGENTS.md) tells it how. It gives you a link; you write the description.
- **In the browser**, for Markdown and CSV files: open the file on GitHub and click the pencil (**Edit file**). Make your change, click **Commit changes...**, pick the option to create a new branch, click **Propose changes**, then **Create pull request**.

## With git

```mermaid
flowchart LR
  A["New branch<br/>from main"] --> B["Draft pull request"]
  B --> C["Bring main in,<br/>npm test, push"]
  C --> D{"CI green and<br/>1 approval?"}
  D -->|not yet| B
  D -->|yes| E["Squash and merge"]
  E --> A
```

1. `git switch main`, `git pull`, then `git switch -c lane2-business`
2. Commit your first change (`git add .`, then `git commit -m "Add the business table"`). Then `git push -u origin HEAD` and open a **draft** pull request, so the group sees your progress.
3. Keep it under about 300 changed lines. Several small ones beat one big one.
4. Commit your work, then bring `main` in and test: `git fetch`, `git merge --no-edit origin/main`, then `npm test`. Commit what it changed and push.
5. Mark it ready. Once one teammate approves and CI is green, repeat step 4, wait for green, then press **Squash and merge**.
6. Start the next piece on a new branch from `main`.

`git merge` says CONFLICT? Before `npm test`, open the files it names in VS Code. Where both sides added lines, keep both (**Accept Both Changes**). Then `git add .` and `git commit --no-edit`.

Stuck for more than a day? Say so in the group chat.

## Never

- Push to `main`, or merge with a red check.
- Edit a migration that is already on `main`. Add a new one. CI refuses the edit.
- Glue values into SQL. Pass them as `$1, $2 …`.
- Commit passwords, keys or `.env` files. If one slips in, tell the group straight away.

## Change the schema

- Add `db/migrations/008_name.sql` with the next free number (`001` to `007` are taken). It applies when `npm run dev` starts; if it is already running, press Enter in its window.
- Edited your own migration before it merged? Run `npm run reset`.
- Same number as a teammate's? Whoever merges second renumbers theirs and runs `npm run reset`.
- Put the rules in the database: `not null`, `unique`, `check`, foreign keys. Screens show its reason for refusing a row.
- Explain a column with `comment on column`. The [database diagram](docs/schema.md) shows it.
- Migrations hold the schema and short fixed lists. Sample rows go in `db/sample/`, numbered like migrations: a new database loads them, and tests don't. After you add, change or pull one, run `npm run reset`. Imported rows load from scripts: `npm run import` brings the full parish data.
- Need an extension such as `citext`? Add it to the `extensions` list in `src/db.ts` too.

SQL style: lowercase, `snake_case`, singular table names, and `id integer generated always as identity primary key`. Call it `account`, not `user` (a reserved word). Use `timestamptz` for moments and `date` for days, passed as text such as `'2026-12-01'`.

## Add a test query

- Add `db/queries/06_name.sql` (01 to 05 are taken). Its first line asks the question as a comment (`-- Which businesses opened in 2026?`). Under it goes one SQL statement. Give each column its own name, such as `b.name as business, i.name as industry`: two columns with the same name show as one.
- Add an `order by`, and use fixed dates such as `'2026-01-01'`, never `now()` or `current_date`, so the result is the same every time.
- `npm test` runs every query on the sample rows and writes `docs/queries.md`. Commit it.

## Add a number

The front page, `/numbers`, draws every file in `db/metrics/`.

1. Copy a file in `db/metrics/`, such as `04_industries.sql`, to the next free number.
2. Change its title (line 1), its chart line (line 2: `line`, `bar`, `tiles`, `table` or `dots`) and its SQL. Name the columns with quoted aliases, such as `count(*) as "Open businesses"`: those are the labels people see. Count only `in_parish` businesses that are not merged (`merged_into_id is null`).
3. Run `npm run dev` and open `/numbers`. `npm test` checks that every file runs.

## Who is signed in

- `c.var.user` is the signed-in person (`id`, `name`, `role`), or `undefined` if nobody is. Everyone in the sample data, 7 per role, signs in at `/sign-in`; the first in each group is the sample person.
- `only('seller')` is a one-line gate. Put it before the handler: `leads.get('/', only('seller'), async (c) => …)`. A screen that is all one role can say `screen.use('*', only('seller'))` once instead. A signed-out visitor goes to sign in, and the wrong role gets a 403 page.
- A private table, such as a seller's leads, hides one person's rows from everyone else. Give the table an `account_id`, then add these two lines in its migration:

  ```sql
  alter table lead enable row level security;
  create policy lead_owner on lead using (account_id = current_setting('app.user_id')::integer);
  ```

  Then read and change its rows only inside `asUser(c.var.db, c.var.user!.id, async (tx) => …)`, using `tx`. The `!` tells TypeScript that `only()` already made sure someone is signed in. The plain `db.query` runs as the database owner and sees every row.

  A view over a private table must be made with `create view … with (security_invoker = true) as …`, or it shows every row to everyone.

  A table with no `account_id` of its own takes its rule from its parent. `api_request` uses `using (api_key_id in (select id from api_key))`, so a developer sees only the calls made with their own keys.

## Add a screen

1. Copy `src/screens/sources.tsx` to a new file, such as `businesses.tsx`. Nothing else to edit: its address is its file name (`/businesses`) and its `title` is its menu link. `export const roles: Role[] = ['seller']` shows that link only to sellers.
2. Copy `test/sources.test.ts` to test it.
3. Write plain HTML: Pico (`public/pico.classless.css`) styles it, and `public/theme.css` gives it the site's dark look. The only classes in a screen are `error`, for a form's error line, and `actions` (`numbers` and `tiles` belong only to the chart and Numbers code). A lone button sits in its own `<p>`, because Pico does not space buttons. Buttons that belong side by side, such as Approve and Reject, sit in one `<div class="actions">`, each button's form directly in it. A lone checkbox sits in a `<fieldset>`.

`sources.tsx` also shows the search box and pages for a long list. Every file in `src/screens/` is a screen, so code that two screens share goes in `src/`, like `src/list.tsx`.

## Change a business

- A screen that changes a business by hand sets `edited_at = now()` in the same statement, as the curator screen does. A re-import leaves the name, address, phone, website and industry of a business with `edited_at` set alone.
- The duplicate pairs are saved by `refresh_duplicate_pairs()`, which the import calls at its end. A business added or changed by hand joins a pair at the next import.
- A test that adds businesses with plain SQL, then reads `duplicate_candidate`, must run `select refresh_duplicate_pairs()` first.

## Add to the API

- The API lives in `src/screens/api.tsx`. It answers in JSON, even for a mistake, and takes the key from the `Authorization: Bearer` header, never from a cookie.
- `src/app.tsx` leaves `/api` out of the cross-site form check, so a program can post to it and get the API's own JSON answer.
- Every call made with a working key leaves one `api_request` row, even a call that fails.
- The API, the site and the command line search through `src/search.ts`. Change the search there, once.

## Write a test

- Tests never touch the network. Code that fetches takes a `fetch` function, and the test passes a fake one.
- Copy `test/sources.test.ts`. `node:assert`, one fact per test, a plain-English name.

## Review a pull request

1. Read the whole diff on GitHub. Ask about any line you can't explain.
2. Commit your own work. Then try theirs: `git fetch`, `git switch <their-branch>`, `git pull`, `npm run reset`, `npm run dev`.
3. Done? Press Ctrl+C, go back to your branch (`git switch -`), then `npm run reset` to drop their migrations.
4. Approve it, or say exactly what to fix.

## Editor

VS Code formats each file when you save. Install the Prettier extension it suggests.

## AI tools

Welcome, with three rules: you can explain every line, you read the whole diff, and you write the pull request description yourself. [AGENTS.md](AGENTS.md) gives coding agents the rules they break most.
