# How we work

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
2. `git push -u origin HEAD`, then open a **draft** pull request, so the group sees your progress.
3. Keep it under about 300 changed lines. Several small ones beat one big one.
4. Bring `main` in and test: `git fetch`, `git merge --no-edit origin/main`, then `npm test`. Commit what it changed and push.
5. Mark it ready. Once one teammate approves and CI is green, repeat step 4, wait for green, then press **Squash and merge**.
6. Start the next piece on a new branch from `main`.

`git merge` says CONFLICT? Open the files it names in VS Code, keep the right lines, then `git add .` and `git commit --no-edit`.

Stuck for more than a day? Say so in the group chat.

## Never

- Push to `main`, or merge with a red check.
- Edit a migration that is already on `main`. Add a new one. CI refuses the edit.
- Glue values into SQL. Pass them as `$1, $2 …`.
- Commit passwords, keys or `.env` files. If one slips in, tell the group straight away.

## Change the schema

- Add `db/migrations/002_business.sql` with the next free number. It applies when `npm run dev` starts; if it is already running, press Enter in its window.
- Edited your own migration before it merged? Run `npm run reset`.
- Same number as a teammate's? Whoever merges second renumbers theirs and runs `npm run reset`.
- Put the rules in the database: `not null`, `unique`, `check`, foreign keys. Screens show its reason for refusing a row.
- Explain a column with `comment on column`. The [database diagram](docs/schema.md) shows it.
- Migrations hold the schema and short fixed lists. Sample rows go in `db/sample/`, numbered like migrations: a new database loads them, and tests don't. After you add or change one, run `npm run reset`. Imported rows load from scripts.
- Need an extension such as `citext`? Add it to the `extensions` list in `src/db.ts` too.

SQL style: lowercase, `snake_case`, singular table names, and `id integer generated always as identity primary key`. Call it `account`, not `user` (a reserved word). Use `timestamptz` for moments and `date` for days, passed as text such as `'2026-12-01'`.

## Add a screen

Copy `src/screens/sources.tsx` and `test/sources.test.ts`, mount the screen in `src/app.tsx`, and link it in `src/page.tsx`.

## Review a pull request

1. Read the whole diff on GitHub. Ask about any line you can't explain.
2. Try it: `git fetch`, `git switch <their-branch>`, `git pull`, `npm run dev`.
3. Done? Press Ctrl+C, `git switch main`, then `npm run reset` to drop their migrations.
4. Approve it, or say exactly what to fix.

## Editor

VS Code formats each file when you save. Install the Prettier extension it suggests.

## AI tools

Welcome, with three rules: you can explain every line, you read the whole diff, and you write the pull request description yourself. [AGENTS.md](AGENTS.md) gives coding agents the rules they break most.
