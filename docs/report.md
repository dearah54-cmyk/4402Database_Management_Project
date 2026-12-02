# Report notes

The report we handed in is [report.pdf](report.pdf): the description, the E-R diagram, the relational schema, the five test queries with their results, the interfaces and who did what. This page keeps the write-ups of the data that the report had no room for.

## Data

The table at the end says where each number came from.

### Real records

The parish's two open datasets come from Open Data BR: Registrations (one row per business account) and Business (one row per address). `npm run import` downloads both.

On 2026-11-17 it loaded:

- 95,069 businesses: 80,891 from Registrations and 14,178 from Business, in 659 industries.
- 67,122 in the parish (31,963 open, 35,159 closed).
- 27,947 outside it (19,576 open, 8,371 closed), kept and flagged.
- 124,421 status changes: 80,891 openings and 43,530 closings.

A new database loads a smaller sample instead: 2,000 rows of each dataset, 4,000 businesses.

### Quality checks

The two datasets overlap, and they spell one business in different ways.

- Registrations holds the parish address id in `tfilingstatus`. 453 of its values are filing numbers, not address ids.
- An address id is a building, so it can hold many businesses.

We look for pairs that may be one business listed twice. A pair matches for one of three reasons: the same address id, the same phone, or a similar name in the same ZIP code. A pair that matches for more than one reason is listed once.

- Full data: 152,769 pairs: 138,715 by address id, 127 by phone and 13,927 by name.
- 4,000-row sample: 3,304 pairs: 3,086, 127 and 91.

Finding the pairs takes about 42 seconds on the full data, so the import saves them in `duplicate_pair`. After that, the curator's page shows the 50 best pairs in 4 milliseconds. A curator keeps one side of a pair. The other is merged into it and leaves the search.

### Generated records

Because the public parish datasets only contain business registrations and locations, `src/generate.ts` populates the application with realistic user activity—including accounts, suggestions, claims, hours, services, lead lists, notes, and API traffic. Using a fixed random seed ensures every database reset produces identical records across all environments. A freshly seeded database creates 35 sample users (seven per role) using `example.com` email addresses, along with 28 business suggestions (6 approved, 11 pending, 11 rejected), 14 ownership claims (7 approved, 5 pending, 2 rejected), 38 business-hour entries, and 17 services. Across the seven seller accounts, the generator builds 17 lead lists containing 119 leads and 116 private notes. Finally, it provisions 10 API keys (including one revoked key) and logs 500 API requests: 444 successful responses, 20 bad requests, 28 not-found responses, and 8 server errors.

### Where the numbers come from

| Numbers                                                                                                         | Where they came from                                                                                            |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 80,891 registrations; 14,178 Business rows; 95,069 businesses; 659 industries                                   | `npm run import` on 2026-11-17, counted afterwards with SQL; a second run gave the same counts                  |
| 67,122 in the parish and 27,947 outside, each split by open and closed; 124,421 status changes                  | The same import, counted with SQL                                                                               |
| 37,361 open and 43,530 closed registrations                                                                     | `select status, count(*)` on the Registrations rows after the import; Business rows all count as open           |
| 152,769 pairs: 138,715; 127; 13,927                                                                             | `select reason, count(*) from duplicate_pair group by reason` after the full import                             |
| 4 ms for the 50 best pairs                                                                                      | `select * from duplicate_candidate order by score desc, business_id, other_id limit 50`, timed on the full data |
| About 42 seconds to find the pairs                                                                              | Timed by running `refresh_duplicate_pairs()` on its own, on the full data                                       |
| 453 filing numbers; 4,000 sample businesses (2,000 of each dataset)                                             | `db/sample/README.md`, counted on the download of 2026-11-14                                                    |
| 3,304 sample pairs: 3,086; 127; 91                                                                              | `npm run reset`, then the same `group by` on `duplicate_pair`, 2026-11-17                                       |
| 35 people; 28 suggestions; 14 claims; 38 hours; 17 services; 17 lists; 119 leads; 116 notes; 10 keys; 500 calls | `npm run reset`, then `count(*)` on each table and `group by status`, 2026-11-17                                |

## Hand-in

- The course takes one PDF of at most 8 pages, in 11-point Arial, on Gradescope. The code is handed in as a link to this repository.
- The report shows 9 screenshots. All 24 are in `docs/screenshots/`, listed in `docs/screens.md`.

## Fresh-clone checks

- 2026-11-27, a clean Mac: a fresh clone ran `npm run dev`, served the site and passed `npm test`.
- 2026-11-30, Windows: a fresh clone served the site and ran `npm test`. One test failed, because it compared the day in UTC with the local day and so failed every evening. That test is fixed.
