-- How many businesses are still open after N years?
-- chart: line
-- note: Percent of businesses opened since 2005 that were still open N years later. Year N counts only businesses opened at least N years ago.
-- note: Only parish registrations have opening dates; the Business dataset has none.
select n::text as "Years open",
  round(100.0 * count(*) filter (where closed_on is null or closed_on >= opened_on + n * interval '1 year') / nullif(count(*), 0), 1) as "All",
  round(100.0 * count(*) filter (where i.group_name = 'Accommodation and Food Services' and (closed_on is null or closed_on >= opened_on + n * interval '1 year'))
        / nullif(count(*) filter (where i.group_name = 'Accommodation and Food Services'), 0), 1) as "Food and drink",
  round(100.0 * count(*) filter (where i.group_name = 'Retail Trade' and (closed_on is null or closed_on >= opened_on + n * interval '1 year'))
        / nullif(count(*) filter (where i.group_name = 'Retail Trade'), 0), 1) as "Retail",
  round(100.0 * count(*) filter (where i.group_name = 'Construction' and (closed_on is null or closed_on >= opened_on + n * interval '1 year'))
        / nullif(count(*) filter (where i.group_name = 'Construction'), 0), 1) as "Construction",
  round(100.0 * count(*) filter (where i.group_name = 'Professional, Scientific, and Technical Services' and (closed_on is null or closed_on >= opened_on + n * interval '1 year'))
        / nullif(count(*) filter (where i.group_name = 'Professional, Scientific, and Technical Services'), 0), 1) as "Professional services"
from generate_series(1, 10) as n
join business b on b.in_parish and b.merged_into_id is null
  and b.opened_on >= '2005-01-01' and b.opened_on <= current_date - n * interval '1 year'
left join industry i on i.id = b.industry_id
group by n
order by n;
