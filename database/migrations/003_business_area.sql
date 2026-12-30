BEGIN;
-- MapPage.jsx filters by this area name. The pin coordinates are defined in 001_initial_schema.sql.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS area VARCHAR(100);
CREATE INDEX IF NOT EXISTS idx_businesses_area ON businesses(area);
COMMIT;