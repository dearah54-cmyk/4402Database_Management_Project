# Test queries

Made by `npm test` from `db/queries/`, run on the sample rows in `db/sample/`. Edit the `.sql` files, not this page.

## 1. Which industry groups have the most open businesses in the parish?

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
| No industry group                                | 749              | 26               |
| Retail Trade                                     | 629              | 22               |
| Other Services (except Public Administration)    | 592              | 21               |
| Professional, Scientific, and Technical Services | 181              | 6                |
| Construction                                     | 166              | 6                |
| Health Care and Social Assistance                | 138              | 5                |
| Accommodation and Food Services                  | 137              | 5                |
| Wholesale Trade                                  | 54               | 2                |
| Transportation and Warehousing                   | 41               | 1                |
| Manufacturing                                    | 39               | 1                |

And 8 more rows (18 in all).

## 2. How many businesses registered in each year from 2015 to 2025, and how many are still open?

File: `02_registrations_per_year.sql`

```sql
select extract(year from opened_on)::integer as opened_year,
       count(*) as registered,
       count(*) filter (where status = 'open') as still_open
from business
where opened_on >= '2015-01-01' and opened_on < '2026-01-01'
group by extract(year from opened_on)
order by opened_year;
```

| opened\_year | registered | still\_open |
| ------------ | ---------- | ----------- |
| 2015         | 72         | 36          |
| 2016         | 78         | 43          |
| 2017         | 70         | 38          |
| 2018         | 75         | 37          |
| 2019         | 73         | 45          |
| 2020         | 77         | 44          |
| 2021         | 75         | 47          |
| 2022         | 49         | 34          |
| 2023         | 45         | 33          |
| 2024         | 44         | 34          |

And 1 more row (11 in all).

## 3. Which parish addresses appear in both datasets? (Duplicate candidates: a Business row and the registrations at its address id.)

File: `03_addresses_in_both_datasets.sql`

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
order by r.accounts desc, b.address_id;
```

| address\_id | business\_name                                 | street                      | registrations |
| ----------- | ---------------------------------------------- | --------------------------- | ------------- |
| 136766      | PAYLESS STORAGE                                | 1765 O'NEAL LN              | 14            |
| 40438       | UPSTAGE THEATRE                                | 1713 WOODDALE BLVD          | 14            |
| 47335       | YVETTE MARIE'S CAFE                            | 1857 STE C GOVERNMENT ST    | 13            |
| 118942      | BATON ROUGE GENERAL MEDICAL CENTER             | 8585 PICARDY AVE            | 11            |
| 109121      | SCORE - COUNSELORS TO AMERICA'S SMALL BUSINESS | 7117 FLORIDA BLVD           | 10            |
| 13746       | FRANKLIN ROOTER SERVICE \& VIDEO INSPECTION    | 11888 OLD HAMMOND HWY       | 10            |
| 15884       | GARDERE VILLAGE SUPERMARKET                    | 1221 STE 1 GARDERE LN       | 10            |
| 122233      | SAFECO INS CO OF AMERICA                       | 9100 BLUEBONNET CENTRE BLVD | 9             |
| 46195       | BURGERSMITH                                    | 18303 PERKINS RD E          | 9             |
| 65631       | W GILBERT FAULK JR                             | 2900 WESTFORK DR            | 9             |

And 977 more rows (987 in all).

## 4. Which ZIP codes have more than 20 open parish businesses, and what share of those whose home status we know are home-based?

File: `04_zips_with_many_open_businesses.sql`

```sql
select zip,
       count(*) as open_businesses,
       count(home_based) as home_status_known,
       round(100.0 * count(*) filter (where home_based) / nullif(count(home_based), 0))::integer as home_based_percent
from business
where in_parish and status = 'open'
group by zip
having count(*) > 20
order by open_businesses desc, zip;
```

| zip   | open\_businesses | home\_status\_known | home\_based\_percent |
| ----- | ---------------- | ------------------- | -------------------- |
| 70816 | 342              | 228                 | 7                    |
| 70806 | 341              | 237                 | 3                    |
| 70809 | 299              | 199                 | 2                    |
| 70802 | 252              | 178                 | 4                    |
| 70808 | 249              | 168                 | 5                    |
| 70815 | 240              | 160                 | 11                   |
| 70810 | 223              | 157                 | 8                    |
| 70805 | 187              | 130                 | 11                   |
| 70817 | 159              | 127                 | 10                   |
| 70814 | 107              | 79                  | 9                    |

And 10 more rows (20 in all).

## 5. Which open businesses are within a quarter mile of the Old State Capitol, nearest first?

File: `05_near_the_old_state_capitol.sql`

```sql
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
```

| business                                                  | street             | industry                         | miles |
| --------------------------------------------------------- | ------------------ | -------------------------------- | ----- |
| OLD STATE CAPITOL GIFT SHOP                               | 100 NORTH BLVD     | Industry not named               | 0     |
| OLD STATE CAPITOL GIFT SHOP                               | 100 NORTH BLVD     | Miscellaneous Store Retailers    | 0.04  |
| OVERTON LEE ATTY                                          | 132 3RD ST         | Industry not named               | 0.09  |
| SADAF CAFE                                                | 321 NORTH BLVD     | Food Services \& Drinking Places | 0.09  |
| TOWN SQUARE PIZZA                                         | 321 NORTH BLVD     | Food Services \& Drinking Places | 0.09  |
| DRINKN \& JAVN                                            | 222 SAINT LOUIS ST | Food Services \& Drinking Places | 0.1   |
| GOVERNOR'S OFFICE OF INDIAN AFFAIRS                       | 150 3RD ST         | Industry not named               | 0.11  |
| WATERMARK BATON ROUGE                                     | 150 3RD ST         | Accommodation                    | 0.11  |
| BLUEGREEN VACATIONS UNLIMITED INC                         | 201 LAFAYETTE ST   | Nonstore Retailers               | 0.13  |
| THE ARC BATON ROUGE - LOUISIANA CAREER DEVELOPMENT CENTER | 121 CONVENTION ST  | Industry not named               | 0.13  |

And 17 more rows (27 in all).
