# How we work

Every change reaches `main` through a pull request with one approving review and passing CI. Keep each change small enough that a teammate can read all of it.

GitHub can't enforce these rules on our private repo yet, so it's on us: never push to `main`, and never merge with a red check.

## The loop

1. Take your issue on GitHub. There is one per work package; if yours isn't there yet, ask in the group chat.
2. Branch from an up-to-date `main`: `git switch main`, `git pull`, then `git switch -c wp2-importers`.
3. Open a draft pull request early, so the group can see your progress.
4. Keep each pull request under about 300 changed lines. Several small ones beat one big one.
5. In the pull request that finishes your issue, write `Closes #12` with your issue's number.
6. Mark it ready for review and get one approval. Right before you merge, bring `main` into your branch (the steps below) and push. If that brought anything in, wait for CI to pass again. Then press **Squash and merge**.
7. Start your next piece on a new branch from `main`, not on the merged one.

If `main` moves while you work, bring its changes into your branch: `git switch main`, `git pull`, `git switch wp2-importers`, `git merge main`.

Stuck for more than a day? Say so in the group chat.

## Reviewing a pull request

1. Read the whole diff on GitHub, and ask about any line you can't explain.
2. To try it: `git fetch`, `git switch` to its branch, then `npm install` and `npm run dev`.
3. Its migrations stay in your local database. Back on `main`, run `npm run reset`.
4. Approve it, or request changes with a comment that says what to fix.

## Changing the schema

The schema lives in `db/migrations/`, one numbered SQL file per change.

- Add a file with the next free number, such as `002_businesses.sql`.
- Never edit a migration that is already merged into `main`. Make the change in a new one. CI refuses a pull request that edits one.
- Run `npm run setup` to apply your migration. If you edit your own unmerged migration, run `npm run reset` to start over.
- Two pull requests used the same number? Whoever merges second renumbers theirs and runs `npm run reset`. Bringing `main` into your branch before you merge shows the clash.
- Put the rules in the database: `not null`, `unique`, `check` and foreign keys. Screens show the database's reason for refusing a row instead of checking the same rule again.
- Migrations hold the schema and short fixed lists, such as the two sources in `001_sources.sql`. Imported, sample and generated rows load from scripts, never from a migration.
- PGlite only has the extensions listed in `src/db.ts`. A migration that needs another, such as `citext`, also adds it there: import it from `@electric-sql/pglite/contrib/citext` and add it to the `extensions` list.

SQL style: lowercase keywords, `snake_case` names, singular table names (`source`, `business`), and `id integer generated always as identity primary key` on tables that need an id. `user` is a reserved word in PostgreSQL, so pick another name for that table, such as `account`. Use `timestamptz` for moments and `date` for calendar days, and pass a calendar day as text such as `'2026-12-01'`, not as a JavaScript `Date`.

## Adding a screen

1. Copy `src/screens/sources.tsx`, rename it, and keep its shape: list, add, edit, delete.
2. Mount it in `src/app.tsx` with `app.route(...)`.
3. Add its link to the menu in `src/page.tsx`.
4. Copy `test/sources.test.ts` to test it.

Always pass values to SQL as `$1, $2 …` parameters, never by gluing strings together.

## Using AI tools

AI tools are welcome. Three rules keep the code ours:

- You can explain every line you submit.
- You read the whole diff before you ask for a review.
- You write the pull request description yourself.

[AGENTS.md](AGENTS.md) gives coding agents such as Claude Code, Codex and Copilot the rules they most often break.

## Never commit

Passwords, API keys or `.env` files. If one slips into a commit, tell the group straight away.
