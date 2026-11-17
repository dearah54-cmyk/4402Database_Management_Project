# Test queries

Made by `npm test` from `db/queries/`, run on the sample rows in `db/sample/`. Edit the `.sql` files, not this page.

## 1. Which industry groups have the most open business rows in the parish (both datasets counted)?

File: `01_open_by_industry_group.sql`

```sql
select coalesce(i.group_name, 'No industry group') as industry_group,
       count(*) as open_businesses,
       round(100.0 * count(*) / (select count(*) from business where in_parish and status = 'open'))::integer as percent_of_all
from business b
left join industry i on i.id = b.industry_id
where b.in_parish and b.status = 'open'
group by coalesce(i.group_name, 'No industry group')
order by open_businesses desc, industry_group;
```

| industry\_group                                  | open\_businesses | percent\_of\_all |
| ------------------------------------------------ | ---------------- | ---------------- |
| Retail Trade                                     | 800              | 28               |
| Other Services (except Public Administration)    | 684              | 24               |
| Health Care and Social Assistance                | 244              | 8                |
| Professional, Scientific, and Technical Services | 226              | 8                |
| Construction                                     | 192              | 7                |
| Accommodation and Food Services                  | 157              | 5                |
| No industry group                                | 118              | 4                |
| Finance and Insurance                            | 72               | 2                |
| Wholesale Trade                                  | 69               | 2                |
| Manufacturing                                    | 60               | 2                |

And 9 more rows (19 in all).

## 2. Which parish address ids appear in both datasets (duplicate candidates)?

File: `02_addresses_in_both_datasets.sql`

```sql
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
```

| address\_id | business\_name                                 | street                      | registrations |
| ----------- | ---------------------------------------------- | --------------------------- | ------------- |
| 40438       | UPSTAGE THEATRE                                | 1713 WOODDALE BLVD          | 14            |
| 136766      | PAYLESS STORAGE                                | 1765 O'NEAL LN              | 14            |
| 47335       | YVETTE MARIE'S CAFE                            | 1857 STE C GOVERNMENT ST    | 13            |
| 118942      | BATON ROUGE GENERAL MEDICAL CENTER             | 8585 PICARDY AVE            | 11            |
| 13746       | FRANKLIN ROOTER SERVICE \& VIDEO INSPECTION    | 11888 OLD HAMMOND HWY       | 10            |
| 15884       | GARDERE VILLAGE SUPERMARKET                    | 1221 STE 1 GARDERE LN       | 10            |
| 109121      | SCORE - COUNSELORS TO AMERICA'S SMALL BUSINESS | 7117 FLORIDA BLVD           | 10            |
| 46195       | BURGERSMITH                                    | 18303 PERKINS RD E          | 9             |
| 65631       | W GILBERT FAULK JR                             | 2900 WESTFORK DR            | 9             |
| 122233      | SAFECO INS CO OF AMERICA                       | 9100 BLUEBONNET CENTRE BLVD | 9             |

And 977 more rows (987 in all).

## 3. Which open businesses are within a quarter mile of the Old State Capitol, nearest first?

File: `03_near_the_old_state_capitol.sql`

```sql
with capitol as (
  select ll_to_earth(30.4467, -91.1890) as spot
)
select b.name as business,
       b.street as street,
       coalesce(i.name, 'Industry not named') as industry,
       round((earth_distance(ll_to_earth(b.latitude, b.longitude), c.spot) / 1609.344)::numeric, 2) as miles
from business b
cross join capitol c
left join industry i on i.id = b.industry_id
where b.in_parish
  and b.status = 'open'
  and b.latitude is not null
  and earth_distance(ll_to_earth(b.latitude, b.longitude), c.spot) < 402.336
order by miles, business, street;
```

| business                                                  | street             | industry                         | miles |
| --------------------------------------------------------- | ------------------ | -------------------------------- | ----- |
| OLD STATE CAPITOL GIFT SHOP                               | 100 NORTH BLVD     | Industry not named               | 0.00  |
| OLD STATE CAPITOL GIFT SHOP                               | 100 NORTH BLVD     | Miscellaneous Store Retailers    | 0.04  |
| OVERTON LEE ATTY                                          | 132 3RD ST         | Industry not named               | 0.09  |
| SADAF CAFE                                                | 321 NORTH BLVD     | Food Services \& Drinking Places | 0.09  |
| TOWN SQUARE PIZZA                                         | 321 NORTH BLVD     | Food Services \& Drinking Places | 0.09  |
| DRINKN \& JAVN                                            | 222 SAINT LOUIS ST | Food Services \& Drinking Places | 0.10  |
| GOVERNOR'S OFFICE OF INDIAN AFFAIRS                       | 150 3RD ST         | Industry not named               | 0.11  |
| WATERMARK BATON ROUGE                                     | 150 3RD ST         | Accommodation                    | 0.11  |
| BLUEGREEN VACATIONS UNLIMITED INC                         | 201 LAFAYETTE ST   | Nonstore Retailers               | 0.13  |
| THE ARC BATON ROUGE - LOUISIANA CAREER DEVELOPMENT CENTER | 121 CONVENTION ST  | Industry not named               | 0.13  |

And 17 more rows (27 in all).

## 4. How many leads does each seller have at each stage, from new to won or lost?

File: `04_seller_leads_by_stage.sql`

```sql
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
```

| seller            | new\_leads | contacted | qualified | proposal | won | lost | all\_leads |
| ----------------- | ---------- | --------- | --------- | -------- | --- | ---- | ---------- |
| Ines Prejean      | 3          | 3         | 3         | 4        | 4   | 4    | 21         |
| Jules Trahan      | 3          | 4         | 4         | 3        | 4   | 3    | 21         |
| Sam Thibodeaux    | 3          | 4         | 4         | 4        | 3   | 3    | 21         |
| Camille Arceneaux | 2          | 2         | 2         | 4        | 2   | 2    | 14         |
| Jules Guidry      | 2          | 3         | 3         | 2        | 2   | 2    | 14         |
| Rene Broussard    | 2          | 2         | 3         | 2        | 2   | 3    | 14         |
| Simone Zeringue   | 2          | 3         | 2         | 2        | 3   | 2    | 14         |

7 rows.

## 5. How many API calls did each developer make in November 2026, and what share of them failed (status 400 or higher)?

File: `05_api_calls_per_developer.sql`

```sql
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
```

| developer         | keys | calls | failed\_calls | failed\_percent |
| ----------------- | ---- | ----- | ------------- | --------------- |
| Beau Delahoussaye | 2    | 100   | 15            | 15.0            |
| Elodie Comeaux    | 2    | 100   | 8             | 8.0             |
| Gaby Comeaux      | 2    | 100   | 7             | 7.0             |
| Devin Fontenot    | 1    | 50    | 5             | 10.0            |
| Ines Arceneaux    | 1    | 50    | 7             | 14.0            |
| Jules Mouton      | 1    | 50    | 5             | 10.0            |
| Marcelle Savoie   | 1    | 50    | 9             | 18.0            |

7 rows.
