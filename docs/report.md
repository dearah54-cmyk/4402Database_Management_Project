# Final report (plan and draft)

Every section of the report, who writes it, where it comes from now, and first drafts of section 1 and the three Data parts.

```mermaid
flowchart LR
  readme["Lane 1<br/>README.md"] --> r0["README setup"]
  er["Lane 2<br/>docs/er/"] --> r2["2 E-R diagram"]
  mig["Lane 2<br/>db/migrations/"] -->|npm test draws| sch["docs/schema.md"] --> r3["3 Relational schema"]
  q["Lane 2<br/>db/queries/"] -->|npm test runs| qd["docs/queries.md"] --> r4["4 Test queries with sample outcomes"]
  scr["Lanes 4, 5<br/>docs/screens.md<br/>and screenshots"] --> r5["5 Interfaces"]
  imp["Lane 3<br/>npm run import<br/>and db/sample/"] --> d1["Data: real records"]
  dup["Lane 3<br/>duplicate_pair<br/>and /curator/duplicates"] --> d2["Data: quality checks"]
  gen["Lane 2<br/>src/generate.ts"] --> d3["Data: generated records"]
  me["Lane 5, by hand"] --> r1["1 Description"]
  git["git history"] -->|npm run report writes| pd["docs/participation.md"] --> r6["6 Participation"]
  me -->|a sentence per person| r6
  classDef made fill:#e6f4ea,stroke:#2e7d32,color:#1b1b1b
  class sch,r3,qd,r4,pd,r6 made
```

Green: made by a command, not written by hand.

| #   | Section                           | Owner      | Comes from                                                                              | Status                                             |
| --- | --------------------------------- | ---------- | --------------------------------------------------------------------------------------- | -------------------------------------------------- |
| -   | README setup                      | Lane 1     | `README.md`                                                                             | Written; the clean-machine check is left           |
| 1   | Description                       | Lane 5     | This file                                                                               | Written below                                      |
| 2   | E-R diagram                       | Lane 2     | `docs/er/README.md`                                                                     | Built: its three diagrams match the 16 tables      |
| 3   | Relational schema                 | Lane 2     | `docs/schema.md`, drawn by `npm test`                                                   | Made by a command                                  |
| 4   | Test queries with sample outcomes | Lane 2     | `db/queries/`, written to `docs/queries.md` by `npm test`                               | Made by a command: 5 queries                       |
| 5   | Interfaces                        | Lanes 4, 5 | `docs/screens.md`, screenshots in `docs/screenshots/`                                   | Screens built, described and screenshotted         |
| 6   | Participation                     | Lane 5     | `docs/participation.md`, written by `npm run report`; lane 5 adds a sentence per person | The command works; run it last, with the sentences |
| -   | Data: real records                | Lane 3     | `npm run import`, `db/sample/`                                                          | Draft below                                        |
| -   | Data: quality checks              | Lane 3     | `duplicate_pair`, the curator's duplicates page                                         | Draft below                                        |
| -   | Data: generated records           | Lane 2     | `src/generate.ts`                                                                       | Draft below                                        |

## 1 Description

East Baton Rouge Parish publishes its business records as open data, but only as raw tables. You can download them, but you can't easily ask them a question. Which businesses are near me? What opened in my ZIP code this year? How many restaurants are still open after five years? Biz-Radar loads those records into a PostgreSQL database and puts a website, a command line and an API on top of it.

The parish publishes two datasets. On 2026-11-17, Registrations had 80,891 business accounts (37,361 open, 43,530 closed), and Business had 14,178 businesses with an address. Both change daily, so `npm run import` can load them again at any time. A curator's edits survive a re-import.

The front page, Numbers, shows what the data says. It has openings and closures each year, how many businesses survive N years, the busiest industries and ZIP codes, a map, and what the data is missing. Each chart is one SQL file in `db/metrics/`.

Five kinds of users sign in, and each has its own screen:

- **Curator:** keeps the data right. Approves or rejects suggestions and claims, edits businesses, closes and reopens them, and merges duplicates.
- **Contributor:** suggests a new business or a fix to one. A curator reviews it.
- **Business owner:** claims their business. After a curator approves the claim, they add opening hours and services.
- **Seller:** keeps private lead lists. Saves businesses as leads, moves each one through the stages from "new" to "won" or "lost", and writes notes. Only the seller can see their own lists. The database enforces this with row-level security, not just the app.
- **Developer:** makes API keys. Other programs send a key to `/api` and get the same search back as JSON.

Anyone who isn't signed in can still read Numbers, search the directory and open any business page.

## Data (drafts)

Short paragraphs for lane 3 and lane 2 to rewrite. The table at the end says where each number came from.

### Real records

We load the parish's two open datasets from Open Data BR: Registrations (one row per business account) and Business (one row per address). `npm run import` downloads both and loaded 95,069 businesses on 2026-11-17: 80,891 from Registrations and 14,178 from Business, in 659 industries. 67,122 are in the parish (31,963 open, 35,159 closed). 27,947 are outside it (19,576 open, 8,371 closed), and they are kept and flagged. The import also wrote 124,421 status changes: 80,891 openings and 43,530 closings. A new database loads a smaller sample instead: 2,000 rows of each dataset, 4,000 businesses.

### Quality checks

The two datasets overlap, and they spell one business in different ways. Registrations holds the parish address id in a column named `tfilingstatus`, and 453 of its values are filing numbers, not address ids. An address id is a building, so it can hold many businesses. We look for pairs that may be one business listed twice, for three reasons: the same address id, the same phone, or a similar name in the same ZIP code. The full data has 152,769 pairs: 138,715 by address id, 127 by phone and 13,927 by name. The 4,000-row sample has 3,304: 3,086, 127 and 91. A pair that matches for more than one reason is listed once. Finding the pairs takes about 42 seconds on the full data, so the import saves them in `duplicate_pair`. After that, the curator's page shows the 50 best pairs in 4 milliseconds. A curator keeps one side of a pair, and the other is merged into it and leaves the search.

### Generated records

Because the public parish datasets only contain business registrations and locations, `src/generate.ts` populates the application with realistic user activity—including accounts, suggestions, claims, hours, services, lead lists, notes, and API traffic. Using a fixed random seed ensures every database reset produces identical records across all environments. A freshly seeded database creates 35 sample users (seven per role) using `example.com` email addresses, along with 28 business suggestions (6 approved, 11 pending, 11 rejected), 14 ownership claims (7 approved, 5 pending, 2 rejected), 38 business-hour entries, and 17 services. Across the seven seller accounts, the generator builds 17 lead lists containing 119 leads and 116 private notes. Finally, it provisions 10 API keys (including one revoked key) and logs 500 API requests: 444 successful responses, 20 bad requests, 28 not-found responses, and 8 server errors.

### Where the numbers come from

| Numbers                                                                                                         | Where they came from                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 80,891 registrations; 14,178 Business rows; 95,069 businesses; 659 industries                                   | `npm run import` on 2026-11-17, counted afterwards with SQL; the integrator's run and a second run for these docs gave the same counts |
| 67,122 in the parish and 27,947 outside, each split by open and closed; 124,421 status changes                  | The same import, counted with SQL                                                                                                      |
| 37,361 open and 43,530 closed registrations                                                                     | `select status, count(*)` on the Registrations rows after the import; Business rows all count as open                                  |
| 152,769 pairs: 138,715; 127; 13,927                                                                             | `select reason, count(*) from duplicate_pair group by reason` after the full import                                                    |
| 4 ms for the 50 best pairs                                                                                      | `select * from duplicate_candidate order by score desc, business_id, other_id limit 50`, timed on the full data                        |
| About 42 seconds to find the pairs                                                                              | The data builder's timing of `refresh_duplicate_pairs()` on its own, on the full data                                                  |
| 453 filing numbers; 4,000 sample businesses (2,000 of each dataset)                                             | `db/sample/README.md`, counted on the download of 2026-11-14                                                                           |
| 3,304 sample pairs: 3,086; 127; 91                                                                              | `npm run reset`, then the same `group by` on `duplicate_pair`, 2026-11-17                                                              |
| 35 people; 28 suggestions; 14 claims; 38 hours; 17 services; 17 lists; 119 leads; 116 notes; 10 keys; 500 calls | `npm run reset`, then `count(*)` on each table and `group by status`, 2026-11-17                                                       |

## Decide

- [ ] What format does the hand-in take (one document, a PDF, the repo)?
- [ ] Is there a page limit?
- [ ] Where is it submitted, and by whom?
- [ ] Do the screenshots go in the report or beside it?

## Left for this lane

- Done: screenshots of each screen, in `docs/screenshots/` and listed in `docs/screens.md`. Retake them after the last screen change.
- Done: the README check on a clean Mac. On 2026-11-27, a fresh clone ran `npm run dev`, served the site, and passed `npm test` (293 tests). Left: the same check on a clean Windows machine.
- Done: section 1. Left: lanes 2 and 3 rewrite the Data drafts in their own words.
- Last, after every lane is merged: add a sentence per person to the participation list, then run `npm run report`.
