-- Which industry groups have the most open business rows in the parish (both datasets counted)?
select coalesce(i.group_name, 'No industry group') as industry_group,
       count(*) as open_businesses,
       round(100.0 * count(*) / (select count(*) from business where in_parish and status = 'open'))::integer as percent_of_all
from business b
left join industry i on i.id = b.industry_id
where b.in_parish and b.status = 'open'
group by coalesce(i.group_name, 'No industry group')
order by open_businesses desc, industry_group;
