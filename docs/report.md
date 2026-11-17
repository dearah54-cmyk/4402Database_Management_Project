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

| #   | Section                           | Owner      | Comes from                                                                              | Status                                                 |
| --- | --------------------------------- | ---------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| -   | README setup                      | Lane 1     | `README.md`                                                                             | Written; the clean-machine check is left               |
| 1   | Description                       | Lane 5     | This file                                                                               | Draft below                                            |
| 2   | E-R diagram                       | Lane 2     | `docs/er/README.md`                                                                     | Built: its three diagrams match the 16 tables          |
| 3   | Relational schema                 | Lane 2     | `docs/schema.md`, drawn by `npm test`                                                   | Made by a command                                      |
| 4   | Test queries with sample outcomes | Lane 2     | `db/queries/`, written to `docs/queries.md` by `npm test`                               | Made by a command: 5 queries                           |
| 5   | Interfaces                        | Lanes 4, 5 | `docs/screens.md`, screenshots (WP8)                                                    | Screens built and described; screenshots not taken yet |
| 6   | Participation                     | Lane 5     | `docs/participation.md`, written by `npm run report`; lane 5 adds a sentence per person | The command works; run it last, with the sentences     |
| -   | Data: real records                | Lane 3     | `npm run import`, `db/sample/`                                                          | Draft below                                            |
| -   | Data: quality checks              | Lane 3     | `duplicate_pair`, the curator's duplicates page                                         | Draft below                                            |
| -   | Data: generated records           | Lane 2     | `src/generate.ts`                                                                       | Draft below                                            |

## 1 Description (draft)

Draft for lane 5 to rewrite in their own words.

Biz-Radar turns the parish's public business records into a database people can search and work with. It holds the businesses registered in East Baton Rouge Parish, with their industry, address and status.

On 2026-11-17 the parish's open data had 80,891 registrations (37,361 open, 43,530 closed) and 14,178 businesses with addresses. It changes daily.

- **Public directory:** anyone searches by name, industry, ZIP code or distance.
- **Private lead workspaces:** a seller saves businesses into lists, tracks each from "new" to "won", and keeps private notes.
- **API:** other programs, including AI agents, query the directory with an API key.

Five kinds of users: curator, contributor, business owner, seller, developer.

## Data (drafts)

Short paragraphs for lane 3 and lane 2 to rewrite. The table at the end says where each number came from.

### Real records

We load the parish's two open datasets from Open Data BR: Registrations (one row per business account) and Business (one row per address). `npm run import` downloads both and loaded 95,069 businesses on 2026-11-17: 80,891 from Registrations and 14,178 from Business, in 659 industries. 67,122 are in the parish (31,963 open, 35,159 closed). 27,947 are outside it (19,576 open, 8,371 closed), and they are kept and flagged. The import also wrote 124,421 status changes: 80,891 openings and 43,530 closings. A new database loads a smaller sample instead: 2,000 rows of each dataset, 4,000 businesses.

### Quality checks

The two datasets overlap, and they spell one business in different ways. Registrations holds the parish address id in a column named `tfilingstatus`, and 453 of its values are filing numbers, not address ids. An address id is a building, so it can hold many businesses. We look for pairs that may be one business listed twice, for three reasons: the same address id, the same phone, or a similar name in the same ZIP code. The full data has 152,769 pairs: 138,715 by address id, 127 by phone and 13,927 by name. The 4,000-row sample has 3,304: 3,086, 127 and 91. A pair that matches for more than one reason is listed once. Finding the pairs takes about 42 seconds on the full data, so the import saves them in `duplicate_pair`. After that, the curator's page shows the 50 best pairs in 4 milliseconds. A curator keeps one side of a pair, and the other is merged into it and leaves the search.

### Generated records

The parish data has no people, suggestions, claims, hours, leads or API calls, so `src/generate.ts` makes them up. The same seed always makes the same rows, so everyone sees the same site. A new database has 35 people, seven for each role, with invented names and `example.com` addresses. They have 28 suggestions (6 approved, 11 pending, 11 rejected), 14 claims (7 approved, 5 pending, 2 rejected), 38 opening hours and 17 services. The seven sellers have 17 lead lists, 119 leads and 116 notes. The 10 API keys (one revoked) made 500 calls: 444 worked, 20 sent a bad request, 28 asked for something missing and 8 failed on our side.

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

- Screenshots of each screen (WP8).
- The README check on a clean Mac and a clean Windows machine (WP8).
- Rewrite section 1 and the Data drafts in your own words, add a sentence per person to the participation list, and run `npm run report` last.
