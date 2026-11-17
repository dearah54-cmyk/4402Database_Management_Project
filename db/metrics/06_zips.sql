-- The 15 ZIP codes with the most open businesses
-- chart: table
select zip as "ZIP",
  count(*) filter (where status = 'open') as "Open",
  count(*) filter (where opened_on between current_date - interval '12 months' and current_date) as "Opened in 12 months",
  count(*) filter (where closed_on between current_date - interval '12 months' and current_date) as "Closed in 12 months",
  count(*) filter (where opened_on between current_date - interval '12 months' and current_date)
    - count(*) filter (where closed_on between current_date - interval '12 months' and current_date) as "Net"
from business
where in_parish and merged_into_id is null and zip is not null
group by zip
order by 2 desc, zip
limit 15;
