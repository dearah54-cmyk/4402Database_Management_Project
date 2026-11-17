-- Where businesses are
-- chart: dots
-- note: Each dot is a patch of about 500 metres. A bigger dot means more businesses. A few points with wrong coordinates, outside the parish, are left off.
select (round(latitude::numeric / 0.005) * 0.005)::float8 as latitude,
       (round(longitude::numeric / 0.005) * 0.005)::float8 as longitude,
       count(*) as value,
       'Open' as kind
from business
where in_parish and merged_into_id is null and status = 'open' and latitude between 30.2 and 30.75 and longitude between -91.4 and -90.9
group by 1, 2
union all
select (round(latitude::numeric / 0.005) * 0.005)::float8,
       (round(longitude::numeric / 0.005) * 0.005)::float8,
       count(*),
       'Opened in the last 12 months'
from business
where in_parish and merged_into_id is null and latitude between 30.2 and 30.75 and longitude between -91.4 and -90.9
  and opened_on between current_date - interval '12 months' and current_date
group by 1, 2
order by 4, 1, 2;
