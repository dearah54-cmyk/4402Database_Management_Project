# How we work

Every change reaches `main` through a pull request with one approving review and passing CI. Keep each change small enough that a teammate can read all of it.

## The loop

1. Take your issue on GitHub. There is one per work package.
2. Branch from an up-to-date `main`: `git switch main`, `git pull`, then `git switch -c wp2-importers`.
3. Open a draft pull request early, so the group can see your progress.
4. Keep each pull request under about 300 changed lines. Several small ones beat one big one.
5. In the pull request that finishes your issue, write `Closes #12` with your issue's number.
6. Mark it ready for review, get one approval, and wait for CI to pass. Then press **Squash and merge**.

Stuck for more than a day? Say so in the group chat.

## Changing the schema

The schema lives in `db/migrations/`, one numbered SQL file per change.

- Add a file with the next free number, such as `002_businesses.sql`.
- Never edit a migration that is already merged into `main`. Make the change in a new one.
- Run `npm run setup` to apply your migration. If you edit your own unmerged migration, run `npm run reset` to start over.
- Two pull requests used the same number? Whoever merges second renumbers theirs.
- Put the rules in the database: `not null`, `unique`, `check` and foreign keys. Screens show the database's reason for refusing a row instead of checking the same rule again.

SQL style: lowercase keywords, `snake_case` names, singular table names (`source`, `business`), and `id integer generated always as identity primary key` on tables that need an id.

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

## Never commit

Passwords, API keys or `.env` files. If one slips into a commit, tell the group straight away.
