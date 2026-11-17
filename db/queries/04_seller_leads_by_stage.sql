-- How many leads does each seller have at each stage, from new to won or lost?
select a.name as seller,
       count(*) filter (where l.stage = 'new') as new_leads,
       count(*) filter (where l.stage = 'contacted') as contacted,
       count(*) filter (where l.stage = 'qualified') as qualified,
       count(*) filter (where l.stage = 'proposal') as proposal,
       count(*) filter (where l.stage = 'won') as won,
       count(*) filter (where l.stage = 'lost') as lost,
       count(*) as all_leads
from account a
join lead l on l.account_id = a.id
where a.role = 'seller'
group by a.id, a.name
order by all_leads desc, seller;
