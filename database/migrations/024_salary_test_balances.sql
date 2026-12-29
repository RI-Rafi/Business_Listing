-- A test balance is an owner setting, not a receipt or a wage adjustment.
CREATE TABLE IF NOT EXISTS salary_test_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  worker_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  work_month VARCHAR(7) NOT NULL,
  total NUMERIC(12,2) NOT NULL CHECK (total > 0 AND total <= 500000),
  payment_id UUID REFERENCES salary_demos(id) ON DELETE SET NULL,
  UNIQUE (business_id, worker_id, work_month, owner_id)
);
