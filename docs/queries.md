# Test queries

Made by `npm test` from `db/queries/`, run on the sample rows in `db/sample/`. Edit the `.sql` files, not this page.

## 1. Example: Which roles do the sample accounts have? Replace this with your own question.

File: `00_example.sql`

```sql
select role, count(*) as accounts
from account
group by role
order by role;
```

| role        | accounts |
| ----------- | -------- |
| contributor | 1        |
| curator     | 1        |
| developer   | 1        |
| owner       | 1        |
| seller      | 1        |

5 rows.
