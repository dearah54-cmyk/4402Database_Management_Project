-- Pairs of businesses that may be the same business written twice (the parish's two datasets
-- often list one business in both). A curator looks at a pair and, if it is a duplicate,
-- merges it (business.merged_into_id).
--
-- Duplicate pairs at the size of the whole parish.
--
-- Finding every pair in 95,000 businesses takes about 42 seconds, far too long for a page that
-- asks for 50 of them. So the pairs are worked out once, by refresh_duplicate_pairs(), which
-- the import calls at its end, and saved in the duplicate_pair table. The duplicate_candidate
-- view reads the table, and leaves out a pair when either side is merged at the moment it is
-- read, so a merge shows at once. One row per pair, with business_id < other_id. Callers sort by score:
--   select * from duplicate_candidate order by score desc, business_id, other_id limit 50
--
-- A business added or edited by hand after the last import shows up in pairs at the next one.
-- Tests and scripts that add businesses with plain SQL call refresh_duplicate_pairs() themselves.
--
-- The three reasons, best first:
--   same address id          score is pg_trgm's similarity() of the two names. An address id is
--                            a building, and one building often holds several different
--                            businesses, so a pair with different names scores low.
--   same phone               score 1.0
--   similar name, same ZIP   score is similarity(), above 0.6, the same ZIP only
-- A pair that matches for more than one reason is saved once, under its highest score. When two
-- reasons tie, the one that sorts first alphabetically wins.
--
-- The name part picks the pairs worth comparing before it compares them. Comparing every pair of
-- names in a ZIP code would take seconds (593,000 pairs for the 4,000 sample rows). pg_trgm cuts a
-- name into trigrams, its three-letter pieces, and similarity() is the share of trigrams two names
-- have in common. Two names that share more than 60% must share at least one of the rarest
-- trigrams of each: the rarest 9 of a name's 22, or the rarest 41 of its 100. So we keep only
-- that rarest part of every name and compare only the pairs that share a trigram in it. This
-- finds exactly the pairs a full comparison would, with a few thousand similarity() calls
-- instead of hundreds of thousands.

create table duplicate_pair (
  business_id integer not null references business on delete cascade,
  other_id    integer not null references business on delete cascade,
  reason      text not null check (reason in ('same address id', 'same phone', 'similar name, same ZIP')),
  score       real not null,
  primary key (business_id, other_id),
  check (business_id < other_id)
);
comment on table duplicate_pair is 'every pair duplicate_candidate may show, found by refresh_duplicate_pairs() at the end of an import; merged businesses are left out when the view is read, not here';
-- "Pairs of this business" reads both sides: the primary key serves business_id, this one other_id.
create index duplicate_pair_other_id on duplicate_pair (other_id);
-- "The 50 best pairs" reads this one in order and stops.
create index duplicate_pair_best on duplicate_pair (score desc, business_id, other_id);

create function refresh_duplicate_pairs() returns void language sql as $$
  -- delete, not truncate: a page that is reading the old pairs is not made to wait.
  delete from duplicate_pair;
  insert into duplicate_pair (business_id, other_id, reason, score)
  with names as materialized (
    select id, zip, show_trgm(name) as trigrams
    from business
    where zip is not null
  ),
  trigram as (
    -- Every trigram of every name, once each, and how many trigrams that name has (n).
    select id, zip, cardinality(trigrams) as n, unnest(trigrams) as trigram
    from names
  ),
  frequency as (
    -- How many names in the ZIP code have each trigram.
    select zip, trigram, count(*) as frequency
    from trigram
    group by zip, trigram
  ),
  prefix as (
    -- The rarest trigrams of each name: its first n - ceil(0.6 * n) + 1, rarest first.
    select id, zip, n, trigram
    from (
      select t.id, t.zip, t.n, t.trigram,
             row_number() over (partition by t.id order by f.frequency, t.trigram) as place
      from trigram t
      join frequency f on f.zip = t.zip and f.trigram = t.trigram
    ) ranked
    where place <= n - (3 * n + 4) / 5 + 1
  ),
  shared as (
    select a.id as business_id, b.id as other_id
    from prefix a
    join prefix b on b.zip = a.zip and b.trigram = a.trigram and b.id > a.id
    -- Names cannot share 60% when one has far more trigrams than the other.
    where a.n * 3 <= b.n * 5 and b.n * 3 <= a.n * 5
    group by a.id, b.id
  ),
  pairs as (
    select a.id as business_id, b.id as other_id, 'same address id'::text as reason,
           similarity(a.name, b.name) as score
    from business a
    join business b on b.address_id = a.address_id and b.id > a.id
    union all
    select a.id, b.id, 'same phone'::text, 1.0::real
    from business a
    join business b on b.phone = a.phone and b.id > a.id
    union all
    select s.business_id, s.other_id, 'similar name, same ZIP'::text, similarity(a.name, b.name)
    from shared s
    join business a on a.id = s.business_id
    join business b on b.id = s.other_id
    where similarity(a.name, b.name) > 0.6::real
  )
  select distinct on (business_id, other_id) business_id, other_id, reason, score
  from pairs
  order by business_id, other_id, score desc, reason;
$$;

create or replace view duplicate_candidate as
select p.business_id, p.other_id, p.reason, p.score
from duplicate_pair p
join business a on a.id = p.business_id and a.merged_into_id is null
join business b on b.id = p.other_id and b.merged_into_id is null;
comment on view duplicate_candidate is 'pairs of businesses that may be one business written twice; business_id < other_id; read from duplicate_pair, which an import refreshes';

-- A database that already holds businesses gets its pairs now.
select refresh_duplicate_pairs();
