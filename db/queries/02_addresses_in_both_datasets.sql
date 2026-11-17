-- Which parish address ids appear in both datasets (duplicate candidates)?
with registrations as (
  select address_id, count(*) as accounts
  from business
  where account_number is not null
  group by address_id
)
select b.address_id as address_id,
       b.name as business_name,
       b.street as street,
       r.accounts as registrations
from business b
join registrations r on r.address_id = b.address_id
where b.account_number is null
order by r.accounts desc, length(b.address_id), b.address_id;
