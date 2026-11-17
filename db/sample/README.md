# Sample data

Real rows from the parish's two business datasets, so everyone can build and test against the real thing.

```mermaid
flowchart LR
  R["Registrations<br/>xw6s-bcqm<br/>80,882 rows"]
  B["Business<br/>nx5f-3fxd<br/>14,178 rows"]
  R <-->|"tfilingstatus = address_id<br/>10,593 Business rows match"| B
  R --> T["Our tables<br/>docs/er/"]
  B --> T
  R -.->|"npm run import: every row"| T
  B -.->|"npm run import: every row"| T
```

## What is here

| File                | Rows  | From          | How picked                                                                                                                                                  |
| ------------------- | ----- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `businesses.csv`    | 2,000 | Business      | All 463 rows with a phone or website, plus 1,537 of the other 13,715, evenly spaced in `address_id` order. Sorted by `address_id`.                          |
| `registrations.csv` | 2,000 | Registrations | 1,600 of the 3,007 rows that match a chosen business, plus 400 of the 77,875 that match none, both evenly spaced in `taccount` order. Sorted by `taccount`. |

The sample leans toward the parish: 160 of its 2,000 Registrations rows (8%) are outside it, against 35% in the full data. It has 996 open and 1,004 closed rows. 987 of the 2,000 businesses find a row in the Registrations sample.

## Columns

Filled is the share of all rows, not only the sample. Keep? is a suggestion for the lane's owner.

### Registrations (29 columns)

| Column              | Holds                                                                 | Filled | Example                                                           | Keep?                         |
| ------------------- | --------------------------------------------------------------------- | ------ | ----------------------------------------------------------------- | ----------------------------- |
| `taccount`          | Account number, 8 digits. Unique: 80,882 values in 80,882 rows        | 100.0% | `00001726`                                                        | yes, it is the key            |
| `tname`             | Trade name                                                            | 100.0% | `ALLIANZ GLOBAL RISKS US INS`                                     | yes, the name people know     |
| `tlegalname`        | Legal name, often the same as `tname`                                 | 100.0% | `ALLIANZ GLOBAL RISKS US INS`                                     | yes, helps name matching      |
| `tacctlocation`     | Location code, 40 values                                              | 99.9%  | `0010`                                                            | decide, pairs with `location` |
| `location`          | Text for the code, such as "Outside EBR Parish"                       | 99.9%  | `Outside Louisiana`                                               | yes, tells who is outside     |
| `tcontactperson`    | A person or a company                                                 | 95.8%  | `ALLIANZ RISKS US INC`                                            | no, personal data             |
| `topendate`         | Open date as text; 21 are after 2026-11-14                            | 100.0% | `1995-01-01T00:00:00.000`                                         | yes, status history           |
| `tstatus`           | `O` open (37,357) or `C` closed (43,525)                              | 100.0% | `O`                                                               | yes, core status              |
| `tclosedate`        | Close date; filled on exactly the closed rows                         | 53.8%  | `2006-12-31T00:00:00.000`                                         | yes, status history           |
| `townership`        | LLC, Corporation, Sole Proprietor and 5 more                          | 89.1%  | `Corporation`                                                     | yes, useful filter            |
| `taccttype`         | Account type code, 35 values                                          | 99.9%  | `6000`                                                            | decide, pairs with `typename` |
| `typename`          | Text for the type; 30,987 say "No Occupational License"               | 99.9%  | `Insurance Company`                                               | decide, many say no licence   |
| `tquickopen`        | `True` on only 2 rows                                                 | 100.0% | `False`                                                           | no, almost never set          |
| `tnaic`             | 6-digit industry code, 65 values                                      | 98.9%  | `524000`                                                          | yes, industry link            |
| `naicname`          | Industry name                                                         | 98.9%  | `Insurance Carriers & Related Activities`                         | no, derive from the code      |
| `naicgroupname`     | Industry group, 19 values                                             | 98.9%  | `Finance and Insurance`                                           | no, derive from the code      |
| `tfilingstatus`     | The parish address id, or a filing number (see Traps)                 | 48.0%  | `121575`                                                          | yes, the join to Business     |
| `tmailaddress1`     | Mailing street                                                        | 99.7%  | `225 W WASHINGTON ST     SUITE`                                   | no, physical address wins     |
| `tmailaddress2`     | Second mailing line                                                   | 8.3%   | `ATTN:  FINANCE DEPARTMENT`                                       | no, mostly empty              |
| `tmailcity`         | Mailing city                                                          | 100.0% | `CHICAGO`                                                         | no, physical address wins     |
| `tmailstate`        | Mailing state                                                         | 99.9%  | `IL`                                                              | no, physical address wins     |
| `tmailzipcode5`     | Mailing ZIP                                                           | 99.8%  | `60606`                                                           | no, physical address wins     |
| `tphysicaladdress1` | Street of the business                                                | 99.7%  | `2350 EMPIRE AVE`                                                 | yes, for matching and maps    |
| `tphysicaladdress2` | Suite or floor                                                        | 5.1%   | `CORPORATED TAX 12TH FLOOR`                                       | decide, mostly empty          |
| `tphysicalcity`     | City                                                                  | 100.0% | `BURBANK`                                                         | yes, location                 |
| `tphysicalstate`    | State                                                                 | 99.9%  | `CA`                                                              | yes, location                 |
| `tphysicalzipcode5` | ZIP                                                                   | 99.8%  | `91504`                                                           | yes, ZIP search               |
| `address_id`        | One letter, 8 values (see Traps)                                      | 100.0% | `L`                                                               | no, not an address id         |
| `geolocation`       | Street, city and state, then `(lat, lon)`; 2,529 have no `(lat, lon)` | 98.7%  | `2350 EMPIRE AVE` / `BURBANK, CA 91504` / `(34.1908, -118.33608)` | decide, for distance search   |

### Business (12 columns)

| Column                | Holds                                               | Filled | Example                                    | Keep?                          |
| --------------------- | --------------------------------------------------- | ------ | ------------------------------------------ | ------------------------------ |
| `business_name`       | Name; 599 names appear more than once               | 100.0% | `DAYS INN BY WYNDHAM`                      | yes, the name                  |
| `full_address`        | Street                                              | 100.0% | `12036 JUSTICE AVE`                        | yes, for matching and maps     |
| `city`                | 9 places; 13,157 are Baton Rouge                    | 100.0% | `BATON ROUGE`                              | yes, location                  |
| `zip`                 | 27 ZIP codes                                        | 100.0% | `70816`                                    | yes, ZIP search                |
| `business_naics_code` | Industry code; blank on 733 rows, not 6 digits on 5 | 94.8%  | `621000`                                   | yes, industry link             |
| `phone_number`        | Phone                                               | 3.0%   | `225-272-9622`                             | yes, rare but valuable         |
| `website`             | Web address                                         | 2.4%   | `http://ymcabr.org/`                       | yes, rare but valuable         |
| `abc`                 | `Yes` 727, `No` 13,259: has an alcohol licence      | 98.6%  | `No`                                       | decide, could be a filter      |
| `address_authority`   | Who issued the address, 9 values                    | 100.0% | `BATON ROUGE`                              | no, not about the business     |
| `address_id`          | The parish address id, unique on every row          | 100.0% | `14666`                                    | yes, the join to Registrations |
| `the_geom`            | A point, longitude then latitude                    | 100.0% | `POINT (-91.047498242218 30.423840314596)` | yes, for distance search       |
| `home_based_business` | `Yes` 1,095, `No` 13,076                            | 100.0% | `No`                                       | yes, the real home flag        |

## Traps

- **`address_id` in Registrations is not an address id.** It holds one letter (M 37,790, L 23,149, I 16,064, Q 3,854, H 19, A 4, S 1, O 1). No Registrations row shares a value with Business `address_id`.
- **The real join is `tfilingstatus`.** 38,800 rows have it; 38,347 are numbers and 453 are filing numbers such as `N-25238`. 21,473 Registrations rows hold an id found in Business, and 10,593 of the 14,178 Business rows find at least one. On those pairs the ZIP agrees 18,211 times and the street is the same text 6,076 times (ignoring case and extra spaces).
- **An address id is a building, not a business.** 14,516 of the 21,473 pairs have a `tname` that differs from the Business name (ignoring case and extra spaces): `GILLEYS GALLERY & FRAMING LLC` and `BRIDAL BOUTIQUE OF BR INC` are both open at 8750 FLORIDA BLVD. The same business is written differently: Registrations has `STATE LUMBER & SUPPLY CO INC` at `2646 HIGHLAND ROAD` where Business has `2646 HIGHLAND RD`, and `COCREHAM BRICK & STONE INC` at `2214 BEAUMONT DRIVE` ZIP 70809 where Business has `2214 BEAUMONT DR` ZIP 70806.
- **Many rows are not in the parish.** 27,946 of 80,882 are coded "Outside EBR Parish" (10,021) or "Outside Louisiana" (17,925). 10,917 of them have a Louisiana street address, so the state alone does not tell you.
- **Thin columns.** `tquickopen` is `True` on 2 rows. Phone is on 425 Business rows and website on 343 (463 have either).
- **One value can span three lines.** `geolocation` has line breaks inside its quotes on all 79,818 filled rows, so `registrations.csv` has 5,950 lines for 2,000 rows.

## Decide

- [ ] Which column joins the datasets: `tfilingstatus` with `address_id` alone, or also name and street? Built: the import does not join them, it keeps both rows. `tfilingstatus` is saved as `business.address_id`, and the duplicates work (`duplicate_pair`) finds the pairs by address id, phone, or a similar name in the same ZIP.
- [ ] Rows outside the parish (27,946): keep and flag, or leave out? Built in 003: kept, and flagged with `business.in_parish`.
- [ ] One business per account (`taccount`), or one per address, since one address id has many accounts? Built as drawn in 003: one per account, plus one per Business-dataset row.
- [ ] Do same-address pairs with different names count as the same business? Built: they are listed as pairs, scored by how alike the two names are, so different names sink to the bottom. A curator decides each pair.
- [ ] Where can phone numbers come from when only 425 Business rows have one? Built: the Business dataset is the only parish source. A contributor can suggest a phone number, and it is saved when a curator approves it.
- [ ] The 453 filing numbers in `tfilingstatus`: drop them or keep them somewhere? Built in 003: kept as text in `business.address_id`.

## How these files were made

On 2026-11-14, from `https://data.brla.gov/resource/xw6s-bcqm.csv` (offsets 0 and 50000) and `https://data.brla.gov/resource/nx5f-3fxd.csv` (offset 0), each with `$limit=50000&$order=:id`. Row counts matched `$select=count(*)` (80,882 and 14,178). Rows are copied as the API gave them, with its field names as the header. The rules are in the first table; evenly spaced means row `floor(i * n / m)` of the `n` sorted rows, for `i` from 0 to `m - 1`.

A new database loads everything in this folder by itself: the `.sql` files as they are, and the two `.csv` files through `src/parish.ts`, which cleans them (see its comments). It then adds the made-up rows from `src/generate.ts`: more people, suggestions, claims, hours, lead lists, keys and API calls. `npm run reset` loads them all again. Tests start empty.

For the whole parish, run `npm run import`. It downloads both datasets from the API and saves every row through the same `src/parish.ts`: 80,891 registrations and 14,178 Business rows on 2026-11-17, 95,069 businesses in all. It is safe to run again.

Data from Open Data BR, City of Baton Rouge and Parish of East Baton Rouge.
