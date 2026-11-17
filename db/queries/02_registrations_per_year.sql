-- How many businesses registered in each year from 2015 to 2025, and how many are still open?
select extract(year from opened_on)::integer as opened_year,
       count(*) as registered,
       count(*) filter (where status = 'open') as still_open
from business
where opened_on >= '2015-01-01' and opened_on < '2026-01-01'
group by extract(year from opened_on)
order by opened_year;
