-- The public directory: every business we know, and the industry it is in.
-- src/parish.ts loads the parish's two datasets into these tables.

-- An industry is a NAICS code. Registrations name 65 of them; the Business dataset uses 656,
-- and for the codes only it uses we have no name.
create table industry (
  id         integer generated always as identity primary key,
  naics_code text not null unique check (naics_code ~ '^[0-9]{6}$'),
  name       text,
  group_name text
);
comment on column industry.naics_code is '6-digit NAICS code, from tnaic or business_naics_code';
comment on column industry.name is 'empty for codes that only the Business dataset uses';
comment on column industry.group_name is 'the wider group, such as Finance and Insurance; for a code with no name, the group of a named code in the same 2-digit NAICS sector';

-- One row per parish registration (an account), plus one per Business-dataset row (an address).
-- The same business can be in both, as two rows. Finding such pairs is the duplicates work;
-- merged_into_id is how a curator records one.
create table business (
  id                  integer generated always as identity primary key,
  source_id           integer not null references source,
  account_number      text unique check (account_number ~ '^[0-9]+$'),
  name                text not null check (length(name) > 0),
  legal_name          text,
  status              text not null check (status in ('open', 'closed')),
  opened_on           date,
  closed_on           date,
  industry_id         integer references industry,
  merged_into_id      integer references business check (merged_into_id <> id),
  street              text,
  city                text,
  state               text,
  zip                 text,
  address_id          text,
  latitude            float8 check (latitude between -90 and 90),
  longitude           float8 check (longitude between -180 and 180),
  phone               text,
  website             text,
  home_based          boolean,
  has_alcohol_licence boolean,
  in_parish           boolean not null,
  -- A Business row has no account number, so its address id is how we find it again.
  constraint business_closed_only check (closed_on is null or status = 'closed'),
  constraint business_has_key check (account_number is not null or address_id is not null),
  -- Both or neither: a point needs both numbers.
  constraint business_point_whole check ((latitude is null) = (longitude is null))
);
comment on column business.source_id is 'the dataset this row came from';
comment on column business.account_number is 'the parish account (taccount); empty on rows from the Business dataset';
comment on column business.name is 'the trade name people know (tname, business_name)';
comment on column business.legal_name is 'from tlegalname; the Business dataset has none';
comment on column business.status is 'Business-dataset rows count as open';
comment on column business.opened_on is 'from topendate; the Business dataset has none';
comment on column business.closed_on is 'from tclosedate; only on closed businesses';
comment on column business.merged_into_id is 'set on the duplicate: the business a curator merged this one into';
comment on column business.street is 'the physical address, not the mailing address';
comment on column business.zip is '5 digits; a ZIP+4 is cut to its first 5, a foreign postal code is kept as written';
comment on column business.address_id is 'the parish address id (tfilingstatus, address_id). Text: 453 registrations hold a filing number such as N-25238. An address id is a building, so many businesses can share one';
comment on column business.latitude is 'from geolocation or the_geom; empty when the dataset has no point';
comment on column business.home_based is 'from home_based_business; empty on registrations';
comment on column business.has_alcohol_licence is 'from abc; empty on registrations';
comment on column business.in_parish is 'false for registrations located "Outside EBR Parish" or "Outside Louisiana"';

-- A row of the Business dataset is found again by its source and address id.
create unique index business_source_address_key on business (source_id, address_id) where account_number is null;
-- The search box: name ilike '%cafe%' uses this one.
create index business_name_trgm on business using gin (name gin_trgm_ops);
create index business_industry_id on business (industry_id);
create index business_zip on business (zip);
