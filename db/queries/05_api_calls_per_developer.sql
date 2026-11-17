-- How many API calls did each developer make in November 2026, and what share of them failed (status 400 or higher)?
select a.name as developer,
       count(distinct k.id) as keys,
       count(r.id) as calls,
       count(r.id) filter (where r.status >= 400) as failed_calls,
       round(100.0 * count(r.id) filter (where r.status >= 400) / nullif(count(r.id), 0), 1) as failed_percent
from account a
join api_key k on k.account_id = a.id
left join api_request r on r.api_key_id = k.id
  and r.requested_at >= '2026-11-01 00:00:00+00' and r.requested_at < '2026-12-01 00:00:00+00'
where a.role = 'developer'
group by a.id, a.name
order by calls desc, developer;
