-- Open businesses by industry group
-- chart: bar
select coalesce(i.group_name, 'No industry group') as "Industry group", count(*) as "Open businesses"
from business b
left join industry i on i.id = b.industry_id
where b.in_parish and b.merged_into_id is null and b.status = 'open'
group by 1
order by 2 desc, 1
limit 12;
