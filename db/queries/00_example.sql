-- Example: Which roles do the sample accounts have? Replace this with your own question.
select role, count(*) as accounts
from account
group by role
order by role;
