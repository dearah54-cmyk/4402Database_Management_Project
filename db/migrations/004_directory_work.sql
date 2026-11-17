-- The rest of the public directory: the history of a business, what contributors and
-- owners send in, and what an owner says about their own business.

-- A suggestion and a claim wait for a curator. Both are decided exactly once: while one is
-- pending nobody has decided it, and once it is approved or rejected we know who and when.

-- Each time a business opens or closes. The import records it with no account.
create table status_change (
  id          integer generated always as identity primary key,
  business_id integer not null references business,
  status      text not null check (status in ('open', 'closed')),
  changed_on  date not null,
  account_id  integer references account,
  created_at  timestamptz not null default now()
);
comment on column status_change.status is 'the status the business changed to';
comment on column status_change.account_id is 'the curator who recorded it; empty when the import did';

-- A contributor's fix to a business, or a new business, for a curator to approve.
create table suggestion (
  id            integer generated always as identity primary key,
  account_id    integer not null references account,
  business_id   integer references business,
  proposed      jsonb not null check (jsonb_typeof(proposed) = 'object' and proposed <> '{}'::jsonb),
  -- A form post cannot store megabytes: a fix of every field fits easily in 4000 characters.
  constraint suggestion_proposed_size check (length(proposed::text) <= 4000),
  note          text check (length(note) <= 2000),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by_id integer references account,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  constraint suggestion_decided_with_status check (
    (status = 'pending' and decided_by_id is null and decided_at is null)
    or (status <> 'pending' and decided_by_id is not null and decided_at is not null)
  )
);
comment on column suggestion.account_id is 'the contributor';
comment on column suggestion.business_id is 'empty when the suggestion is a new business';
comment on column suggestion.proposed is 'only the fields the contributor changed, keyed by business column name, such as {"phone": "225-555-0100"}; never empty';
comment on column suggestion.decided_by_id is 'the curator; set together with decided_at when the status is not pending';

-- An owner's claim that a business is theirs.
create table claim (
  id            integer generated always as identity primary key,
  account_id    integer not null references account,
  business_id   integer not null references business,
  evidence      text not null check (length(evidence) between 1 and 2000),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by_id integer references account,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  constraint claim_decided_with_status check (
    (status = 'pending' and decided_by_id is null and decided_at is null)
    or (status <> 'pending' and decided_by_id is not null and decided_at is not null)
  )
);
comment on column claim.account_id is 'the owner';
comment on column claim.evidence is 'how the owner proves the business is theirs, such as a phone number';
comment on column claim.decided_by_id is 'the curator; set together with decided_at when the status is not pending';
-- A business can be claimed by one owner at a time: a pending or an approved claim blocks another.
-- A rejected claim does not.
create unique index claim_one_live_per_business on claim (business_id) where status in ('pending', 'approved');

-- When a business is open. One row per open day; a day with no row is a day it is closed.
create table business_hours (
  id          integer generated always as identity primary key,
  business_id integer not null references business,
  weekday     smallint not null check (weekday between 0 and 6),
  opens_at    time not null,
  closes_at   time not null,
  constraint business_hours_opens_before_closes check (opens_at < closes_at),
  constraint business_hours_one_per_day unique (business_id, weekday)
);
comment on column business_hours.weekday is '0 is Sunday, 6 is Saturday';

-- What a business offers.
create table service (
  id          integer generated always as identity primary key,
  business_id integer not null references business,
  name        text not null check (length(name) between 1 and 100),
  description text not null default '' check (length(description) <= 2000),
  constraint service_name_once unique (business_id, name)
);

-- The screens list and filter by these. business_hours and service are already covered by
-- their unique constraints, which start with business_id.
create index status_change_business_id on status_change (business_id);
create index suggestion_account_id on suggestion (account_id);
create index suggestion_business_id on suggestion (business_id);
create index suggestion_status on suggestion (status);
create index claim_account_id on claim (account_id);
create index claim_business_id on claim (business_id);
create index claim_status on claim (status);

-- The duplicates work looks for businesses that share an address id or a phone number.
create index business_address_id on business (address_id);
create index business_phone on business (phone);

-- "Within 3 miles of here": the search finds the businesses in a box around the point with this
-- index, then measures only those. Without it, every search measures every business.
create index business_earth on business using gist (ll_to_earth(latitude, longitude));

-- A curator's hand edits. A re-import keeps the name, address, phone, website and industry of a
-- business a curator changed, so the screens set this each time a curator edits one.
alter table business add column edited_at timestamptz;
comment on column business.edited_at is 'when a curator last changed this business by hand; a re-import keeps their changes';

-- Where a business that a contributor suggested comes from, once a curator approves it.
insert into source (name, homepage, may_store, attribution) values
  ('Biz-Radar contributors', 'https://github.com/dearah54-cmyk/4402Database_Management_Project', true, '');

-- Such a business has no parish account number or address id, so a row a curator has edited by
-- hand may go without them. Every other row still needs one.
alter table business drop constraint business_has_key;
alter table business add constraint business_has_key
  check (account_number is not null or address_id is not null or edited_at is not null);
