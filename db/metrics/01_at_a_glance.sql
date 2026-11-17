-- At a glance
-- chart: tiles
-- note: Open now counts both city datasets, so a business can appear twice until a curator merges it.
select
  count(*) filter (where status = 'open') as "Open now",
  count(*) filter (where opened_on between current_date - interval '12 months' and current_date) as "Opened in the last 12 months",
  count(*) filter (where closed_on between current_date - interval '12 months' and current_date) as "Closed in the last 12 months",
  count(*) filter (where opened_on between current_date - 30 and current_date) as "New in the last 30 days"
from business
where in_parish and merged_into_id is null;
