-- Which industries are opening more businesses?
-- chart: bar
-- note: Openings in the last three full years against the three years before. Only industry groups with at least 100 openings in the earlier years.
with openings as (
  select coalesce(i.group_name, 'No industry group') as grp,
         count(*) filter (where b.opened_on >= make_date(extract(year from current_date)::integer - 3, 1, 1)
                            and b.opened_on <  make_date(extract(year from current_date)::integer, 1, 1)) as recent,
         count(*) filter (where b.opened_on >= make_date(extract(year from current_date)::integer - 6, 1, 1)
                            and b.opened_on <  make_date(extract(year from current_date)::integer - 3, 1, 1)) as earlier
  from business b
  left join industry i on i.id = b.industry_id
  where b.in_parish and b.merged_into_id is null
  group by 1
)
select grp as "Industry group", round(100.0 * (recent - earlier) / earlier, 1) as "Change in openings %"
from openings
where earlier >= 100
order by 2 desc, 1;
