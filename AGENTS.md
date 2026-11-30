# Instructions for coding agents

Read and follow [CONTRIBUTING.md](CONTRIBUTING.md) before you change anything. The rules agents break most often:

- Never edit a migration in `db/migrations/` that is already on `main`. Add a new file with the next free number.
- Migrations hold the schema and short fixed lists, like the two sources in `001_sources.sql`. Sample rows go in `db/sample/` (tests don't load them); imported rows load from scripts.
- Pass values to SQL as `$1, $2 …` parameters, never by building SQL strings.
- Inside `db.transaction(async (tx) => …)`, use `tx` for every query, never `db`.
- Stop `npm run dev` before running any other script that opens the database: Ctrl+C in its terminal, or `pkill -f "tsx watch.*src/server.ts"`. Killing only the npm process leaves the server running and holding `data/pglite.lock`.
- Read and change private rows only through `asUser()`. The plain `db.query` sees every row. Views over private tables use `with (security_invoker = true)`.
- A curator's change to a business sets `edited_at` in the same statement, so a re-import keeps its edited fields. A registration's status and closing date still follow the parish data; the Business dataset has no status, so a re-import never changes it.
- A test that adds businesses with plain SQL and then reads `duplicate_candidate` must run `select refresh_duplicate_pairs()` first. To empty `business` in a test, use `truncate business cascade`: other tables point at it.
- A lone button in a screen sits in its own `<p>`. Buttons that belong side by side (Approve and Reject) sit in one `<div class="actions">`, each button's form directly in it. The only classes in a screen are `error` and `actions`; `numbers` and `tiles` belong only to the chart and Numbers code. A lone checkbox sits in a `<fieldset>`.
- A number on the front page is one file in `db/metrics/`: line 1 is the title, line 2 is `-- chart: line|bar|tiles|table|dots`, optional `-- note:` lines follow, then one SQL statement with no parameters. Name columns with quoted aliases (`as "Opened"`). Count only `in_parish` businesses with `merged_into_id is null`.
- Tests never use the network. Do not run `npm run import` to check a change: it downloads about 95,000 businesses and takes minutes.
- The API (`src/screens/api.tsx`) answers in JSON only and reads the key from the `Authorization` header, never a cookie.
- Copy the shape of `src/screens/sources.tsx` and `test/sources.test.ts` for new screens and tests. Ask before inventing a new pattern.
- Run `npm test` before you say a change is done, and commit what it changes: it formats files and rewrites `docs/schema.md` and `docs/queries.md`.
- Never commit secrets or `.env` files.
- Each lane's starting file (CONTRIBUTING.md, "Your lane") has **Decide** items. Those choices belong to the person and their group: ask them, never settle one yourself.
- Asked to hand in work? Never push to `main`. On `main`, first make a branch named for the lane and topic: `git switch -c lane2-business`. Run `npm test`, commit everything, then `git push -u origin HEAD`. Give the person this link to open the pull request, with your branch name in it: `https://github.com/dearah54-cmyk/4402Database_Management_Project/compare/main...lane2-business?quick_pull=1`. They write its description.
