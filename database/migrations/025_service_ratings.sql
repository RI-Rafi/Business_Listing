BEGIN;

-- A completed service has one customer and at most one rating. Keep the
-- score anonymous if the customer's account is subsequently deleted.
ALTER TABLE service_person_work_sessions
  ADD COLUMN IF NOT EXISTS rating smallint
    CHECK (rating IS NULL OR (work_type = 'service' AND rating BETWEEN 1 AND 5));

CREATE INDEX IF NOT EXISTS received_services
  ON service_person_work_sessions(customer_user_id, ended_at DESC)
  WHERE work_type = 'service' AND customer_user_id IS NOT NULL;
-- Unrated sessions have NULL scores. Public averages count only sessions with a submitted rating.
CREATE INDEX IF NOT EXISTS public_service_ratings
  ON service_person_work_sessions(service_person_user_id, business_id) INCLUDE (rating)
  WHERE rating IS NOT NULL;

COMMIT;
