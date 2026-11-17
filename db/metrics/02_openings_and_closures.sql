-- Openings and closures each year
-- chart: line
-- note: This year is only partly over, so its numbers are small.
-- note: Closures in 2024 run about twice a usual year; the data does not say why.
with b as (
  select opened_on, closed_on from business where in_parish and merged_into_id is null
),
opened as (
  select extract(year from opened_on)::integer as yr, count(*) as n
  from b where opened_on between '2005-01-01' and current_date group by 1
),
closed as (
  select extract(year from closed_on)::integer as yr, count(*) as n
  from b where closed_on between '2005-01-01' and current_date group by 1
)
select y::text as "Year", coalesce(o.n, 0) as "Opened", coalesce(c.n, 0) as "Closed"
from generate_series(2005, extract(year from current_date)::integer) as y
left join opened o on o.yr = y
left join closed c on c.yr = y
order by y;
