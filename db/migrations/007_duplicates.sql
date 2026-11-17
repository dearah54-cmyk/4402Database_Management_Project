-- Pairs of businesses that may be the same business written twice (the parish's two datasets
-- often list one business in both). A curator looks at a pair and, if it is a duplicate,
-- merges it (business.merged_into_id).
--
-- One row per pair, with business_id < other_id. Merged rows are left out. A pair that
-- matches for more than one reason is listed once, under its best reason. Callers sort by score:
--   select * from duplicate_candidate order by score desc, business_id, other_id limit 50
--
-- The three reasons, best first:
--   same address id          score 1.0. An address id is a building, so this is a hint, not proof.
--   same phone               score 1.0
--   similar name, same ZIP   score is pg_trgm's similarity(), above 0.6
--
-- Comparing every pair of names in a ZIP code would take seconds (593,000 pairs for the 4,000
-- sample rows), so the name part first picks the pairs worth comparing. pg_trgm cuts a name
-- into trigrams, its three-letter pieces, and similarity() is the share of trigrams two names
-- have in common. Two names that share more than 60% must share at least one of the rarest
-- trigrams of each: the rarest 9 of a name's 22, or the rarest 41 of its 100. So we keep only
-- that rarest part of every name and compare only the pairs that share a trigram in it. This
-- finds exactly the pairs a full comparison would, with a few thousand similarity() calls
-- instead of hundreds of thousands.
create view duplicate_candidate as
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
  select a.id as business_id, b.id as other_id, 'same address id'::text as reason, 1.0::real as score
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
-- Merged rows are dropped last. Filtering them out earlier would not save work, and on a
-- database that has gathered no statistics yet (PGlite never does) it misleads the planner
-- into comparing every row with every other row.
select distinct on (p.business_id, p.other_id) p.business_id, p.other_id, p.reason, p.score
from pairs p
join business a on a.id = p.business_id and a.merged_into_id is null
join business b on b.id = p.other_id and b.merged_into_id is null
order by p.business_id, p.other_id, p.score desc, p.reason
-- offset 0 keeps a caller's own where and join out of this query. PostgreSQL would otherwise
-- push them in, and on a database with no statistics (PGlite never has any) that can pick a plan
-- that takes half a minute. Now every call costs about the same, a fraction of a second.
offset 0;
comment on view duplicate_candidate is 'pairs of businesses that may be one business written twice; business_id < other_id';
