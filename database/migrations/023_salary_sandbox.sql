BEGIN;

-- Editable test amounts never enter salary_payments or affect wages.
ALTER TABLE salary_demos
  ADD COLUMN gateway_tran_id VARCHAR(30) UNIQUE,
  ADD COLUMN gateway_val_id VARCHAR(50) UNIQUE,
  ADD COLUMN updated_at TIMESTAMPTZ,
  DROP CONSTRAINT salary_demos_demo_channel_check,
  DROP CONSTRAINT salary_demos_status_check,
  ADD CHECK (demo_channel IN ('Cash salary','bKash','Nagad','Visa','Mastercard','SSLCommerz')),
  ADD CHECK (status IN ('pending','simulated','failed','cancelled')),
  ADD CHECK ((demo_channel = 'SSLCommerz') = (gateway_tran_id IS NOT NULL)),
  ADD CHECK (status <> 'pending' OR gateway_tran_id IS NOT NULL),
  ADD CHECK ((demo_channel = 'SSLCommerz' AND status = 'simulated') = (gateway_val_id IS NOT NULL));

COMMIT;
