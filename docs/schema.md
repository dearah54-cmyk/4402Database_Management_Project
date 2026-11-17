# Database diagram

`npm test` draws this from `db/migrations/`, so never edit it by hand.

```mermaid
erDiagram
  "industry" |o..o{ "business" : "industry_id"
  "business" |o..o{ "business" : "merged_into_id"
  "source" ||..o{ "business" : "source_id"
  "account" {
    integer id PK
    text name
    text email UK
    text role "what the person may do: it decides which screens they can use"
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
  }
  "industry" {
    integer id PK
    text naics_code UK "6-digit NAICS code, from tnaic or business_naics_code"
    text name "empty for codes that only the Business dataset uses"
    text group_name "the wider group, such as Finance and Insurance; for a code with no name, the group of a named code in the same 2-digit NAICS sector"
  }
  "source" {
    integer id PK
    text name UK
    text homepage
    boolean may_store "false: fetch it live, never save a copy"
    text attribution "the credit line we must show, if any"
  }
```
