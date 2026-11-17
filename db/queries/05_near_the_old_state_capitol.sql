-- Which open businesses are within a quarter mile of the Old State Capitol, nearest first?
with capitol as (
  select ll_to_earth(30.4467, -91.1890) as spot
)
select b.name as business,
       b.street as street,
       coalesce(i.name, 'Industry not named') as industry,
       round((earth_distance(ll_to_earth(b.latitude, b.longitude), c.spot) / 1609.344)::numeric, 2)::float8 as miles
from business b
cross join capitol c
left join industry i on i.id = b.industry_id
where b.in_parish
  and b.status = 'open'
  and b.latitude is not null
  and earth_distance(ll_to_earth(b.latitude, b.longitude), c.spot) < 402.336
order by miles, business, street;
