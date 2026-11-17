# E-R diagram

The design the tables were built from. All three parts are built, in migrations `002` to `008`. [`docs/schema.md`](../schema.md) shows the exact tables, and `npm test` redraws it from the migrations.

```mermaid
flowchart LR
  P1["1 Public directory<br/>source, industry, business, status_change,<br/>business_hours, service, suggestion, claim,<br/>duplicate_pair"]
  P2["2 Private lead workspaces<br/>workspace, lead_list, lead, note"]
  P3["3 API<br/>api_key, api_request"]
  A(["account<br/>drawn in part 2, used by all three"])
  P1 -- "business is listed as a lead" --> P2
  A --- P1
  A --- P2
  A --- P3
```

How to read the lines: `||` exactly one, `|o` zero or one, `o{` zero or more, `o|` at most one. A solid line means the link is part of the child's primary key. A dashed line means it is not.

## Part 1, Public directory

Built in `001`, `003`, `004` and `008`. Migration `007` first drew the duplicates as a view, and `008` saves them in `duplicate_pair`.

```mermaid
erDiagram
  "source" ||..o{ "business" : "supplies"
  "industry" |o..o{ "business" : "classifies"
  "business" |o..o{ "business" : "absorbs"
  "business" ||..o{ "status_change" : "has history"
  "business" ||..o{ "business_hours" : "opens at"
  "business" ||..o{ "service" : "offers"
  "business" |o..o{ "suggestion" : "gets fixes"
  "business" ||..o{ "claim" : "is claimed in"
  "business" ||--o{ "duplicate_pair" : "is first of"
  "business" ||--o{ "duplicate_pair" : "is second of"
  "account" |o..o{ "status_change" : "records a close"
  "account" ||..o{ "suggestion" : "proposes"
  "account" |o..o{ "suggestion" : "decides"
  "account" ||..o{ "claim" : "makes"
  "account" |o..o{ "claim" : "decides"
  "source" {
    integer id PK
    text name UK
    text homepage
    boolean may_store
    text attribution
  }
  "industry" {
    integer id PK
    text naics_code UK "from tnaic"
    text name "from naicname"
    text group_name "from naicgroupname"
  }
  "business" {
    integer id PK
    integer source_id FK "where we first saw it"
    text account_number UK "from taccount"
    text name "from tname"
    text legal_name "from tlegalname"
    text status "open or closed"
    date opened_on "from topendate"
    date closed_on "from tclosedate"
    integer industry_id FK
    integer merged_into_id FK "set on the duplicate"
    text street "from tphysicaladdress1"
    text city
    text state
    text zip "from tphysicalzipcode5"
    text address_id "parish address id"
    float8 latitude "from geolocation"
    float8 longitude "from geolocation"
    text phone "from phone_number"
    text website
    boolean home_based "from home_based_business"
    boolean has_alcohol_licence "from abc"
    boolean in_parish "false when outside the parish"
    timestamptz edited_at "when a curator last changed it"
  }
  "status_change" {
    integer id PK
    integer business_id FK
    text status "open or closed"
    date changed_on
    integer account_id FK "the curator; empty when the import did"
    timestamptz created_at
  }
  "business_hours" {
    integer id PK
    integer business_id FK, UK
    smallint weekday UK "0 is Sunday"
    time opens_at
    time closes_at
  }
  "service" {
    integer id PK
    integer business_id FK, UK
    text name UK
    text description
  }
  "suggestion" {
    integer id PK
    integer account_id FK "the contributor"
    integer business_id FK "empty for a new business"
    jsonb proposed "only the fields suggested"
    text note
    text status "pending, approved, rejected"
    integer decided_by_id FK "the curator"
    timestamptz decided_at
    timestamptz created_at
  }
  "claim" {
    integer id PK
    integer account_id FK "the owner"
    integer business_id FK
    text evidence "how the owner proves it"
    text status "pending, approved, rejected"
    integer decided_by_id FK "the curator"
    timestamptz decided_at
    timestamptz created_at
  }
  "duplicate_pair" {
    integer business_id PK, FK
    integer other_id PK, FK
    text reason "same address id, same phone, similar name"
    real score
  }
  "account" {
    integer id PK
  }
```

Decide:

- [ ] One `business` row per parish account (drawn), or one per place? Registrations has one row per account; the Business dataset has one per address id and no account number. Built as drawn in 003: one row per account, plus one row per Business-dataset row (no account number). Matching the two is lane 3's duplicates work. Built: `duplicate_pair` (008) holds the pairs, which every import refreshes, and a curator merges them on `/curator/duplicates`.
- [ ] Address as columns on `business` (drawn), or an `address` table keyed by the parish address id? In Registrations that id is in `tfilingstatus`, not `address_id`, and 453 values such as `A-103454` are not numbers. Built as drawn in 003: columns on `business`, with `address_id` as text.
- [ ] How is a merge of two duplicates recorded so nothing is lost? `merged_into_id` on the duplicate (drawn), or a `merge` table that says who merged, when and why? Built as drawn in 003. Built: the curator screen sets it, and moves any business already merged into the duplicate over to the one kept. Who merged and when is not recorded, only `edited_at`.
- [ ] Which parish columns do we keep? Left out: `tcontactperson` (often a person's name), `townership`, `taccttype`, `tacctlocation`, `tquickopen`, `tphysicaladdress2`, the mailing address, and Business's `address_authority`. Add any back? Built as drawn in 003: none added back.
- [ ] Does a `suggestion` hold its changes as one `jsonb` column (drawn), or as one row per field changed? Built as drawn in 004: one `jsonb` object with only the fields that changed, never empty, at most 4,000 characters.
- [ ] Does `industry` hold the 65 short NAICS codes in Registrations (drawn), or a full NAICS list? The Business dataset uses 656 codes, 599 of them not in Registrations (3,613 rows). Built in 003: a row for every code either dataset uses, with a name only where Registrations gives one (65 codes). Not a full NAICS list. The sample rows give 287 industries and the full import 659.

## Part 2, Private lead workspaces

Built in `002` and `005`.

```mermaid
erDiagram
  "account" ||..o{ "workspace" : "owns"
  "workspace" ||..o{ "lead_list" : "keeps"
  "lead_list" ||..o{ "lead" : "holds"
  "business" ||..o{ "lead" : "is saved as"
  "lead" ||..o{ "note" : "has"
  "account" {
    integer id PK
    text name
    text email UK
    text role "curator, contributor, owner, seller, developer"
  }
  "workspace" {
    integer id PK
    integer account_id FK
    text name
    timestamptz created_at
  }
  "lead_list" {
    integer id PK
    integer account_id FK "the seller, with workspace_id"
    integer workspace_id FK
    text name
    timestamptz created_at
  }
  "lead" {
    integer id PK
    integer account_id FK "the seller, with lead_list_id"
    integer lead_list_id FK
    integer business_id FK
    text stage "new to won or lost"
    timestamptz created_at
    timestamptz updated_at
  }
  "note" {
    integer id PK
    integer account_id FK "the seller, with lead_id"
    integer lead_id FK
    text body
    timestamptz created_at
    timestamptz updated_at
  }
  "business" {
    integer id PK
  }
```

Decide:

- [ ] Does every private table get its own `account_id`, so `asUser()` hides other people's rows with the one-line rule from `sign-in`, or does only `workspace` have it (drawn) and the rest reach it through joins? Built: every private table has its own `account_id`, and each child points at its parent together with it, so a lead cannot sit in another seller's list.
- [ ] Does a workspace have one owner (drawn), or a team (add a `workspace_member` table)? Built as drawn: one owner. A seller's first visit to `/lead-lists` makes the workspace "My workspace".
- [ ] Is `stage` a text column with a check (drawn), or a `stage` table? Built as drawn: a text column with a check. The six stages are new, contacted, qualified, proposal, won and lost.
- [ ] Does a note hang on the `lead` (drawn), or on the `business`, so it survives when the lead is deleted? Built as drawn: on the lead. Deleting a lead deletes its notes.
- [ ] Can one business sit in several lists of one workspace (drawn), or only once per workspace? Built as drawn: several lists, but only once in each list.
- [ ] Does an account have one role (drawn), or several (an `account_role` table)? A seller may also be a developer. Built as drawn in 002: one role per account, a check on the `role` column.

## Part 3, API

Built in `006`.

```mermaid
erDiagram
  "account" ||..o{ "api_key" : "creates"
  "api_key" ||..o{ "api_request" : "makes"
  "account" {
    integer id PK
  }
  "api_key" {
    integer id PK
    integer account_id FK
    text name "the owner's label"
    text key_hash UK "never the key itself"
    text key_prefix "first characters, to spot it"
    timestamptz created_at
    timestamptz revoked_at "empty while active"
  }
  "api_request" {
    integer id PK
    integer api_key_id FK
    text path
    smallint status "HTTP status sent back"
    timestamptz requested_at
  }
```

Decide:

- [ ] Do we store the API key (so we can show it again) or only its hash (drawn: show it once, when it is made)? Built as drawn: only the hash. The whole key shows once, on the page that follows making it.
- [ ] One `api_request` row per call (drawn: the usage count is a `count(*)`), or one counter row per key per day? Built as drawn: one row per call. A call with a key we do not know, or a revoked one, leaves no row.
- [ ] Is a key revoked by setting `revoked_at` (drawn: the request history stays), or by deleting the row? Built as drawn: `revoked_at`, and the key's calls stay.

## Built

| Part                 | Migrations              | Tables                                                                                                |
| -------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------- |
| 1 Public directory   | 001, 003, 004, 007, 008 | source, industry, business, status_change, business_hours, service, suggestion, claim, duplicate_pair |
| 2 Private lead lists | 002, 005                | account, workspace, lead_list, lead, note                                                             |
| 3 API                | 006                     | api_key, api_request                                                                                  |

The five test queries are in `db/queries/` and the generated rows come from `src/generate.ts`.
