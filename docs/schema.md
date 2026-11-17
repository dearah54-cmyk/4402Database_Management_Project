# Database diagram

`npm test` draws this from `db/migrations/`, so never edit it by hand.

```mermaid
erDiagram
  "account" ||..o{ "api_key" : "account_id"
  "api_key" ||..o{ "api_request" : "api_key_id"
  "industry" |o..o{ "business" : "industry_id"
  "business" |o..o{ "business" : "merged_into_id"
  "source" ||..o{ "business" : "source_id"
  "business" ||..o{ "business_hours" : "business_id"
  "account" ||..o{ "claim" : "account_id"
  "business" ||..o{ "claim" : "business_id"
  "account" |o..o{ "claim" : "decided_by_id"
  "business" ||--o{ "duplicate_pair" : "business_id"
  "business" ||--o{ "duplicate_pair" : "other_id"
  "lead_list" ||..o{ "lead" : "account_id, lead_list_id"
  "business" ||..o{ "lead" : "business_id"
  "workspace" ||..o{ "lead_list" : "account_id, workspace_id"
  "lead" ||..o{ "note" : "account_id, lead_id"
  "business" ||..o{ "service" : "business_id"
  "account" |o..o{ "status_change" : "account_id"
  "business" ||..o{ "status_change" : "business_id"
  "account" ||..o{ "suggestion" : "account_id"
  "business" |o..o{ "suggestion" : "business_id"
  "account" |o..o{ "suggestion" : "decided_by_id"
  "account" ||..o{ "workspace" : "account_id"
  "account" {
    integer id PK
    text name
    text email UK
    text role "what the person may do: it decides which screens they can use"
  }
  "api_key" {
    integer id PK
    integer account_id FK
    text name "the owner's own label, such as 'my laptop'"
    text key_hash UK "hex SHA-256 of the whole key, never the key itself"
    text key_prefix "the first 8 characters of the key, so a developer can tell their keys apart"
    timestamptz created_at
    timestamptz revoked_at "empty while the key works"
  }
  "api_request" {
    integer id PK
    integer api_key_id FK
    text path
    smallint status "the HTTP status we sent back"
    timestamptz requested_at
  }
  "business" {
    integer id PK
    integer source_id FK "the dataset this row came from"
    text account_number UK "the parish account (taccount); empty on rows from the Business dataset"
    text name "the trade name people know (tname, business_name)"
    text legal_name "from tlegalname; the Business dataset has none"
    text status "Business-dataset rows count as open"
    date opened_on "from topendate; the Business dataset has none"
    date closed_on "from tclosedate; only on closed businesses"
    integer industry_id FK
    integer merged_into_id FK "set on the duplicate: the business a curator merged this one into"
    text street "the physical address, not the mailing address"
    text city
    text state
    text zip "5 digits; a ZIP+4 is cut to its first 5, a foreign postal code is kept as written"
    text address_id "the parish address id (tfilingstatus, address_id). Text: 453 registrations hold a filing number such as N-25238. An address id is a building, so many businesses can share one"
    float8 latitude "from geolocation or the_geom; empty when the dataset has no point"
    float8 longitude
    text phone
    text website
    boolean home_based "from home_based_business; empty on registrations"
    boolean has_alcohol_licence "from abc; empty on registrations"
    boolean in_parish "false for registrations located 'Outside EBR Parish' or 'Outside Louisiana'"
    timestamptz edited_at "when a curator last changed this business by hand; a re-import keeps their changes"
  }
  "business_hours" {
    integer id PK
    integer business_id FK, UK
    smallint weekday UK "0 is Sunday, 6 is Saturday"
    time opens_at
    time closes_at
  }
  "claim" {
    integer id PK
    integer account_id FK "the owner"
    integer business_id FK
    text evidence "how the owner proves the business is theirs, such as a phone number"
    text status
    integer decided_by_id FK "the curator; set together with decided_at when the status is not pending"
    timestamptz decided_at
    timestamptz created_at
  }
  "duplicate_pair" {
    integer business_id PK, FK
    integer other_id PK, FK
    text reason
    real score
  }
  "industry" {
    integer id PK
    text naics_code UK "6-digit NAICS code, from tnaic or business_naics_code"
    text name "empty for codes that only the Business dataset uses"
    text group_name "the wider group, such as Finance and Insurance; for a code with no name, the group of a named code in the same 2-digit NAICS sector"
  }
  "lead" {
    integer id PK, UK
    integer account_id FK, UK
    integer lead_list_id FK, UK
    integer business_id FK, UK
    text stage "where the sale stands, from new to won or lost"
    timestamptz created_at
    timestamptz updated_at "the screen sets it to now() when it changes the lead"
  }
  "lead_list" {
    integer id PK, UK
    integer account_id FK, UK
    integer workspace_id FK, UK
    text name UK
    timestamptz created_at
  }
  "note" {
    integer id PK
    integer account_id FK
    integer lead_id FK
    text body
    timestamptz created_at
    timestamptz updated_at "the screen sets it to now() when it changes the note"
  }
  "service" {
    integer id PK
    integer business_id FK, UK
    text name UK
    text description
  }
  "source" {
    integer id PK
    text name UK
    text homepage
    boolean may_store "false: fetch it live, never save a copy"
    text attribution "the credit line we must show, if any"
  }
  "status_change" {
    integer id PK
    integer business_id FK
    text status "the status the business changed to"
    date changed_on
    integer account_id FK "the curator who recorded it; empty when the import did"
    timestamptz created_at
  }
  "suggestion" {
    integer id PK
    integer account_id FK "the contributor"
    integer business_id FK "empty when the suggestion is a new business"
    jsonb proposed "only the fields the contributor changed, keyed by business column name, such as {'phone': '225-555-0100'}; never empty"
    text note
    text status
    integer decided_by_id FK "the curator; set together with decided_at when the status is not pending"
    timestamptz decided_at
    timestamptz created_at
  }
  "workspace" {
    integer id PK, UK
    integer account_id FK, UK
    text name UK
    timestamptz created_at
  }
```
