-- Indexes for two charts on the Numbers page: the map (db/metrics/07_map.sql) and the data
-- gaps (db/metrics/08_data_gaps.sql). Timed on the full parish data (95,169 businesses), the
-- map went from about 206 ms to 101 ms and the data gaps from about 33 ms to 18 ms. The other
-- six charts do not use them. Merged duplicates are left out, as the charts leave them out.

create index business_status_opened_on on business (status, opened_on) where merged_into_id is null;
create index business_status_closed_on on business (status, closed_on) where merged_into_id is null;
