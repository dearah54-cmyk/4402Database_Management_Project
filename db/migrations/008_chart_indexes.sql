SQL
CREATE INDEX IF NOT EXISTS idx_business_status_opened_on
  ON business (status, opened_on)
  WHERE merged_into_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_business_status_closed_on
  ON business (status, closed_on)
  WHERE merged_into_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_business_industry_status
  ON business (industry_id, status)
  WHERE merged_into_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_business_zip_status
  ON business (zip, status)
  WHERE merged_into_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_business_home_based
  ON business (home_based, industry_id)
  WHERE merged_into_id IS NULL;
