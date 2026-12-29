BEGIN;

CREATE TABLE IF NOT EXISTS advance_service_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_person_id uuid NOT NULL REFERENCES business_service_people(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  expires_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN
    ('pending','accepted','rejected','cancelled','expired','in_progress','completed','no_show')),
  accepted_at timestamptz,
  reminder_sent_at timestamptz,
  due_notification_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS one_pending_appointment
  ON advance_service_bookings(service_person_id, customer_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS advance_provider_schedule
  ON advance_service_bookings(service_person_id, starts_at) WHERE status IN ('accepted','in_progress');
CREATE INDEX IF NOT EXISTS advance_customer_schedule
  ON advance_service_bookings(customer_id, starts_at) WHERE status IN ('pending','accepted','in_progress');
CREATE INDEX IF NOT EXISTS advance_alerts
  ON advance_service_bookings(starts_at) WHERE status='accepted';
CREATE INDEX IF NOT EXISTS advance_expiry
  ON advance_service_bookings(expires_at) WHERE status='pending';

-- Finish alongside the existing wage/history trigger, including timer expiry
-- detected on a later read of the shop or employee records.
CREATE OR REPLACE FUNCTION complete_advance_service() RETURNS trigger AS $$
BEGIN
  UPDATE advance_service_bookings SET status='completed'
   WHERE service_person_id=OLD.id AND status='in_progress';
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_complete_advance_service
AFTER UPDATE OF status ON business_service_people FOR EACH ROW
WHEN (OLD.status='busy' AND NEW.status<>'busy')
EXECUTE FUNCTION complete_advance_service();

COMMIT;
