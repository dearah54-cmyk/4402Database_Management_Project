-- The API: the keys developers make, and a row for every call made with one.

-- We keep only the hash of a key, so a leaked database does not leak working keys. The key is
-- shown once, when it is made. A key is revoked by setting revoked_at, which keeps its history.
create table api_key (
  id         integer generated always as identity primary key,
  account_id integer not null references account,
  name       text not null check (length(name) between 1 and 100),
  key_hash   text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  key_prefix text not null check (length(key_prefix) = 8),
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
comment on column api_key.name is 'the owner''s own label, such as "my laptop"';
comment on column api_key.key_hash is 'hex SHA-256 of the whole key, never the key itself';
comment on column api_key.key_prefix is 'the first 8 characters of the key, so a developer can tell their keys apart';
comment on column api_key.revoked_at is 'empty while the key works';
create index api_key_account_id on api_key (account_id);

-- A developer sees only their own keys through asUser(). The API itself looks a key up with the
-- plain db.query, which sees all of them.
alter table api_key enable row level security;
create policy api_key_owner on api_key using (account_id = current_setting('app.user_id')::integer);

-- One row per call. A developer's usage is a count of their keys' rows.
create table api_request (
  id           integer generated always as identity primary key,
  api_key_id   integer not null references api_key,
  path         text not null,
  status       smallint not null check (status between 100 and 599),
  requested_at timestamptz not null default now()
);
comment on column api_request.status is 'the HTTP status we sent back';
create index api_request_key_time on api_request (api_key_id, requested_at);

-- A developer sees only the calls made with their own keys: api_key's own rule hides the other
-- keys. The API itself writes and reads with the plain db.query, which skips the rule.
alter table api_request enable row level security;
create policy api_request_owner on api_request using (api_key_id in (select id from api_key));
