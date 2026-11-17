-- Which ZIP codes have more than 20 open parish business rows (both datasets), and what share of those with a known home status are home-based?
select zip,
       count(*) as open_businesses,
       count(home_based) as home_status_known,
       round(100.0 * count(*) filter (where home_based) / nullif(count(home_based), 0))::integer as home_based_percent
from business
where in_parish and status = 'open'
group by zip
having count(*) > 20
order by open_businesses desc, zip;
