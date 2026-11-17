-- What the data is missing
-- chart: tiles
-- note: Anyone signed in as a contributor can fill a gap: open a business and press Suggest a fix.
select
  round(100.0 * count(*) filter (where phone is not null) / nullif(count(*), 0), 1) as "Have a phone %",
  round(100.0 * count(*) filter (where website is not null) / nullif(count(*), 0), 1) as "Have a website %",
  round(100.0 * count(*) filter (where latitude is not null) / nullif(count(*), 0), 1) as "On the map %",
  (select count(*) from business
   where in_parish and merged_into_id is null and (opened_on < '1990-01-01' or opened_on > current_date)) as "Odd opening dates"
from business
where in_parish and merged_into_id is null and status = 'open';
