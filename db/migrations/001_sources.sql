-- Extensions the later migrations use: cube and earthdistance answer
-- "which businesses are within 5 miles", and pg_trgm finds near-duplicate
-- business names.
create extension if not exists cube;
create extension if not exists earthdistance;
create extension if not exists pg_trgm;

-- A source is a place our data comes from. Every imported or fetched record
-- will point at one, so we always know where a fact came from and whether
-- we may keep a copy of it.
create table source (
  id          integer generated always as identity primary key,
  name        text not null unique check (length(name) between 1 and 100),
  homepage    text not null check (homepage ~ '^https?://'),
  may_store   boolean not null,
  attribution text not null default ''
);
comment on column source.may_store is 'false: fetch it live, never save a copy';
comment on column source.attribution is 'the credit line we must show, if any';

insert into source (name, homepage, may_store, attribution) values
  ('Businesses Registered with EBR Parish', 'https://data.brla.gov/d/xw6s-bcqm', true,
   'City of Baton Rouge and Parish of East Baton Rouge, Open Data BR'),
  ('Business', 'https://data.brla.gov/d/nx5f-3fxd', true,
   'City of Baton Rouge and Parish of East Baton Rouge, Open Data BR');
