BEGIN;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS booking_response_seconds smallint
  NOT NULL DEFAULT 60 CHECK (booking_response_seconds IN (30,60,120));

-- Identify the individual request, not just its reusable seat, in both staff views.
ALTER TABLE business_service_people ADD COLUMN IF NOT EXISTS booking_id uuid;
UPDATE business_service_people SET booking_id=gen_random_uuid()
 WHERE status='booked' AND booking_id IS NULL;

CREATE TABLE IF NOT EXISTS service_booking_cooldowns (
  assignment_id uuid NOT NULL REFERENCES business_service_people(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  minutes smallint NOT NULL CHECK (minutes IN (2,5,10,15,20,25,30)),
  blocked_until timestamptz NOT NULL,
  PRIMARY KEY (assignment_id,customer_id)
);

COMMIT;
