# Final report (plan and draft)

Every section of the report, who writes it and where it comes from, plus a first draft of section 1.

```mermaid
flowchart LR
  readme["Lane 1<br/>README.md"] --> r0["README setup"]
  er["Lane 2<br/>docs/er/"] --> r2["2 E-R diagram"]
  mig["Lane 2<br/>db/migrations/"] -->|npm test draws| sch["docs/schema.md"] --> r3["3 Relational schema"]
  q["Lane 2<br/>db/queries/"] -->|npm test runs| qd["docs/queries.md"] --> r4["4 Test queries with sample outcomes"]
  scr["Lanes 4, 5<br/>docs/screens.md<br/>and screenshots"] --> r5["5 Interfaces"]
  imp["Lane 3<br/>importers<br/>and db/sample/"] --> d1["Data: real records"]
  dup["Lane 3<br/>duplicates view"] --> d2["Data: quality checks"]
  gen["Lane 2<br/>generated-data script"] --> d3["Data: generated records"]
  me["Lane 5, by hand"] --> r1["1 Description"]
  git["git history"] -->|npm run report writes| pd["docs/participation.md"] --> r6["6 Participation"]
  me -->|a sentence per person| r6
  classDef made fill:#e6f4ea,stroke:#2e7d32,color:#1b1b1b
  class sch,r3,qd,r4,pd,r6 made
```

Green: made by a command, not written by hand.

| #   | Section                           | Owner      | Comes from                                                                                                               | Status      |
| --- | --------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------ | ----------- |
| -   | README setup                      | Lane 1     | `README.md`                                                                                                              | Written     |
| 1   | Description                       | Lane 5     | This file                                                                                                                | Draft below |
| 2   | E-R diagram                       | Lane 2     | `docs/er/`                                                                                                               | Not started |
| 3   | Relational schema                 | Lane 2     | `docs/schema.md`, drawn by `npm test`                                                                                    | Not started |
| 4   | Test queries with sample outcomes | Lane 2     | `db/queries/`, written to `docs/queries.md` by `npm test`                                                                | Not started |
| 5   | Interfaces                        | Lanes 4, 5 | `docs/screens.md`, screenshots (WP8)                                                                                     | Not started |
| 6   | Participation                     | Lane 5     | `npm run report` writes `docs/participation.md`; lane 5 adds a sentence per person in the final report, not in that file | Not started |
| -   | Data: real records                | Lane 3     | Importers, `db/sample/`                                                                                                  | Not started |
| -   | Data: quality checks              | Lane 3     | The duplicates view                                                                                                      | Not started |
| -   | Data: generated records           | Lane 2     | The generated-data script                                                                                                | Not started |

## 1 Description (draft)

Draft for lane 5 to rewrite in their own words.

Biz-Radar turns the parish's public business records into a database people can search and work with. It holds the businesses registered in East Baton Rouge Parish, with their industry, address and status.

On 2026-11-14 the parish's open data had 80,882 registrations (37,357 open, 43,525 closed) and 14,178 businesses with addresses. It changes daily.

- **Public directory:** anyone searches by name, industry, ZIP code or distance.
- **Private lead workspaces:** a seller saves businesses into lists, tracks each from "new" to "won", and keeps private notes.
- **API:** other programs, including AI agents, query the directory with an API key.

Five kinds of users: curator, contributor, business owner, seller, developer.

## Decide

- [ ] What format does the hand-in take (one document, a PDF, the repo)?
- [ ] Is there a page limit?
- [ ] Where is it submitted, and by whom?
- [ ] Do the screenshots go in the report or beside it?

## Next for this lane

- The API and the developer screen (WP7).
- The command-line tool for imports and queries (WP7).
- The README check on a clean Mac and a clean Windows machine (WP8).
