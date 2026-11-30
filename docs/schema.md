# Relational schema

`npm test` writes this from `db/migrations/`, so never edit it by hand. A primary key is underlined. An arrow points from a foreign key to the table it refers to. A note on a column is its `comment on column`.

**source**(<ins>id</ins>, name, homepage, may_store, attribution)

- Unique: name
- `may_store`: false: fetch it live, never save a copy
- `attribution`: the credit line we must show, if any

**account**(<ins>id</ins>, name, email, role)

- Unique: email
- `role`: what the person may do: it decides which screens they can use

**industry**(<ins>id</ins>, naics_code, name, group_name)

- Unique: naics_code
- `naics_code`: 6-digit NAICS code, from tnaic or business_naics_code
- `name`: empty for codes that only the Business dataset uses
- `group_name`: the wider group, such as Finance and Insurance; for a code with no name, the group of a named code in the same 2-digit NAICS sector

**business**(<ins>id</ins>, source_id, account_number, name, legal_name, status, opened_on, closed_on, industry_id, merged_into_id, street, city, state, zip, address_id, latitude, longitude, phone, website, home_based, has_alcohol_licence, in_parish, edited_at)

- source_id → source(id)
- industry_id → industry(id)
- merged_into_id → business(id)
- Unique: account_number
- `source_id`: the dataset this row came from
- `account_number`: the parish account (taccount); empty on rows from the Business dataset
- `name`: the trade name people know (tname, business_name)
- `legal_name`: from tlegalname; the Business dataset has none
- `status`: Business-dataset rows count as open
- `opened_on`: from topendate; the Business dataset has none
- `closed_on`: from tclosedate; only on closed businesses
- `merged_into_id`: set on the duplicate: the business a curator merged this one into
- `street`: the physical address, not the mailing address
- `zip`: 5 digits; a ZIP+4 is cut to its first 5, a foreign postal code is kept as written
- `address_id`: the parish address id (tfilingstatus, address_id). Text: 453 registrations hold a filing number such as N-25238. An address id is a building, so many businesses can share one
- `latitude`: from geolocation or the_geom; empty when the dataset has no point
- `home_based`: from home_based_business; empty on registrations
- `has_alcohol_licence`: from abc; empty on registrations
- `in_parish`: false for registrations located "Outside EBR Parish" or "Outside Louisiana"
- `edited_at`: when a curator last changed this business by hand; a re-import keeps their changes

**status_change**(<ins>id</ins>, business_id, status, changed_on, account_id, created_at)

- business_id → business(id)
- account_id → account(id)
- `status`: the status the business changed to
- `account_id`: the curator who recorded it; empty when the import did

**suggestion**(<ins>id</ins>, account_id, business_id, proposed, note, status, decided_by_id, decided_at, created_at)

- account_id → account(id)
- business_id → business(id)
- decided_by_id → account(id)
- `account_id`: the contributor
- `business_id`: empty when the suggestion is a new business
- `proposed`: only the fields the contributor changed, keyed by business column name, such as {"phone": "225-555-0100"}; never empty
- `decided_by_id`: the curator; set together with decided_at when the status is not pending

**claim**(<ins>id</ins>, account_id, business_id, evidence, status, decided_by_id, decided_at, created_at)

- account_id → account(id)
- business_id → business(id)
- decided_by_id → account(id)
- `account_id`: the owner
- `evidence`: how the owner proves the business is theirs, such as a phone number
- `decided_by_id`: the curator; set together with decided_at when the status is not pending

**business_hours**(<ins>id</ins>, business_id, weekday, opens_at, closes_at)

- business_id → business(id)
- Unique: (business_id, weekday)
- `weekday`: 0 is Sunday, 6 is Saturday

**service**(<ins>id</ins>, business_id, name, description)

- business_id → business(id)
- Unique: (business_id, name)

**workspace**(<ins>id</ins>, account_id, name, created_at)

- account_id → account(id)
- Unique: (id, account_id)
- Unique: (account_id, name)

**lead_list**(<ins>id</ins>, account_id, workspace_id, name, created_at)

- (workspace_id, account_id) → workspace(id, account_id)
- Unique: (id, account_id)
- Unique: (workspace_id, name)

**lead**(<ins>id</ins>, account_id, lead_list_id, business_id, stage, created_at, updated_at)

- (lead_list_id, account_id) → lead_list(id, account_id)
- business_id → business(id)
- Unique: (id, account_id)
- Unique: (lead_list_id, business_id)
- `stage`: where the sale stands, from new to won or lost
- `updated_at`: the screen sets it to now() when it changes the lead

**note**(<ins>id</ins>, account_id, lead_id, body, created_at, updated_at)

- (lead_id, account_id) → lead(id, account_id)
- `updated_at`: the screen sets it to now() when it changes the note

**api_key**(<ins>id</ins>, account_id, name, key_hash, key_prefix, created_at, revoked_at)

- account_id → account(id)
- Unique: key_hash
- `name`: the owner's own label, such as "my laptop"
- `key_hash`: hex SHA-256 of the whole key, never the key itself
- `key_prefix`: the first 8 characters of the key, so a developer can tell their keys apart
- `revoked_at`: empty while the key works

**api_request**(<ins>id</ins>, api_key_id, path, status, requested_at)

- api_key_id → api_key(id)
- `status`: the HTTP status we sent back

**duplicate_pair**(<ins>business_id</ins>, <ins>other_id</ins>, reason, score)

every pair duplicate_candidate may show, found by refresh_duplicate_pairs() at the end of an import; merged businesses are left out when the view is read, not here

- business_id → business(id)
- other_id → business(id)
