# E-R diagram

The design the tables were built from. All three parts are built, in migrations `001` to `007`. [`docs/schema.md`](../schema.md) lists the exact tables, and `npm test` rewrites it from the migrations.

| Part                      | Migrations         | Tables                                                                                                |
| ------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------- |
| 1 Public directory        | 001, 003, 004, 007 | source, industry, business, status_change, business_hours, service, suggestion, claim, duplicate_pair |
| 2 Private lead workspaces | 002, 005           | account, workspace, lead_list, lead, note                                                             |
| 3 API                     | 006                | api_key, api_request                                                                                  |

The five test queries are in `db/queries/` and the generated rows come from `src/generate.ts`.

`account` is drawn in part 2 and used by all three parts. A business is saved as a lead in part 2.

How to read the lines:

- `||` exactly one, `|o` zero or one, `o{` zero or more, `o|` at most one.
- A solid line is part of the child's primary key. A dashed line is not.
- A foreign key is drawn as a line, not listed as an attribute. The columns are in [docs/schema.md](../schema.md).

## Part 1, Public directory

Built in `001`, `003`, `004` and `007`.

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
    text account_number UK "from taccount"
    text name "from tname"
    text legal_name "from tlegalname"
    text status "open or closed"
    date opened_on "from topendate"
    date closed_on "from tclosedate"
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
    text status "open or closed"
    date changed_on
    timestamptz created_at
  }
  "business_hours" {
    integer id PK
    smallint weekday "0 is Sunday; one row per business and weekday"
    time opens_at
    time closes_at
  }
  "service" {
    integer id PK
    text name "one row per business and name"
    text description
  }
  "suggestion" {
    integer id PK
    jsonb proposed "only the fields suggested"
    text note
    text status "pending, approved, rejected"
    timestamptz decided_at
    timestamptz created_at
  }
  "claim" {
    integer id PK
    text evidence "how the owner proves it"
    text status "pending, approved, rejected"
    timestamptz decided_at
    timestamptz created_at
  }
  "duplicate_pair" {
    text reason "same address id, same phone, similar name"
    real score
  }
  "account" {
    integer id PK
  }
```

Decide:

- [x] One `business` row per parish account, plus one per Business-dataset row (one per address id, no account number). `duplicate_pair` holds the matches, which every import refreshes. A curator merges them on `/curator/duplicates`.
- [x] Address is columns on `business`. `address_id` is text: in Registrations the id sits in `tfilingstatus`, and 453 values such as `A-103454` are not numbers.
- [x] A merge is `merged_into_id` on the duplicate. The curator screen sets it and moves businesses already merged into the duplicate over to the one kept. Who merged is not recorded; `edited_at` is the only trace.
- [x] Left-out parish columns, none added back: `tcontactperson` (often a person's name), `townership`, `taccttype`, `tacctlocation`, `tquickopen`, `tphysicaladdress2`, the mailing address, and Business's `address_authority`.
- [x] A `suggestion` holds its changes as one `jsonb` object with only the changed fields, never empty, at most 4,000 characters.
- [x] `industry` has a row for every code either dataset uses, not a full NAICS list. A code has a name only where Registrations gives one (65 codes). The Business dataset uses 656 codes, 599 of them not in Registrations (3,613 rows). The sample has 287 industries, the full import 659.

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
    text name
    timestamptz created_at
  }
  "lead_list" {
    integer id PK
    text name
    timestamptz created_at
  }
  "lead" {
    integer id PK
    text stage "new to won or lost"
    timestamptz created_at
    timestamptz updated_at
  }
  "note" {
    integer id PK
    text body
    timestamptz created_at
    timestamptz updated_at
  }
  "business" {
    integer id PK
  }
```

Decide:

- [x] Every private table has its own `account_id`, so `asUser()` hides other people's rows with one rule. Each child points at its parent together with it, so a lead cannot sit in another seller's list.
- [x] A workspace has one owner. A seller's first visit to `/lead-lists` makes the workspace "My workspace".
- [x] `stage` is a text column with a check: new, contacted, qualified, proposal, won, lost.
- [x] A note hangs on the lead. Deleting a lead deletes its notes.
- [x] A business can sit in several lists of one workspace, but once in each list.
- [x] An account has one role, a check on the `role` column. A seller cannot also be a developer.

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
    text name "the owner's label"
    text key_hash UK "never the key itself"
    text key_prefix "first characters, to spot it"
    timestamptz created_at
    timestamptz revoked_at "empty while active"
  }
  "api_request" {
    integer id PK
    text path
    smallint status "HTTP status sent back"
    timestamptz requested_at
  }
```

Decide:

- [x] Only the key's hash is stored. The whole key shows once, on the page after making it.
- [x] One `api_request` row per call, so usage is a `count(*)`. A call with an unknown or revoked key leaves no row.
- [x] A key is revoked by setting `revoked_at`. The key's calls stay.
