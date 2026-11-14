# Instructions for coding agents

Read and follow [CONTRIBUTING.md](CONTRIBUTING.md) before you change anything. The rules agents break most often:

- Never edit a migration in `db/migrations/` that is already on `main`. Add a new file with the next free number.
- Migrations hold the schema and short fixed lists, like the two sources in `001_sources.sql`. Sample rows go in `db/sample/` (tests don't load them); imported rows load from scripts.
- Pass values to SQL as `$1, $2 …` parameters, never by building SQL strings.
- Inside `db.transaction(async (tx) => …)`, use `tx` for every query, never `db`.
- Stop `npm run dev` before running any other script that opens the database: Ctrl+C in its terminal, or `pkill -f "tsx watch.*src/server.ts"`. Killing only the npm process leaves the server running and holding `data/pglite.lock`.
- Read and change private rows only through `asUser()`. The plain `db.query` sees every row. Views over private tables use `with (security_invoker = true)`.
- Copy the shape of `src/screens/sources.tsx` and `test/sources.test.ts` for new screens and tests. Ask before inventing a new pattern.
- Run `npm test` before you say a change is done, and commit what it changes: it formats files and redraws `docs/schema.md`.
- Never commit secrets or `.env` files.
