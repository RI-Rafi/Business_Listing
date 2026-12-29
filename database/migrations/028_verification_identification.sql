BEGIN;

-- Existing trade license photos stay in place. Every submission needs at least one ID.
ALTER TABLE business_verifications
  ADD COLUMN IF NOT EXISTS nid_photo bytea,
  ADD COLUMN IF NOT EXISTS tin_photo bytea,
  ADD COLUMN IF NOT EXISTS passport_photo bytea,
  ADD COLUMN IF NOT EXISTS additional_requested boolean NOT NULL DEFAULT false,
  ALTER COLUMN license_photo DROP NOT NULL;

ALTER TABLE business_verifications DROP CONSTRAINT IF EXISTS verification_has_identification;
ALTER TABLE business_verifications ADD CONSTRAINT verification_has_identification
  CHECK (num_nonnulls(license_photo, nid_photo, tin_photo, passport_photo) >= 1);

COMMIT;
