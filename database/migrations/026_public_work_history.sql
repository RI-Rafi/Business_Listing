BEGIN;

-- A seat disappears when a worker leaves. Only the worker can choose to
-- publish their past work afterwards. Existing former assignments stay private.
CREATE TABLE IF NOT EXISTS former_service_history_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  UNIQUE (user_id, business_id)
);

-- A new accepted assignment has its own privacy switch. Never let a previous
-- share become visible again when this new seat is eventually released.
CREATE OR REPLACE FUNCTION clear_former_history_share() RETURNS trigger AS $$
BEGIN
  DELETE FROM former_service_history_shares
    WHERE user_id=NEW.user_id AND business_id=NEW.business_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_clear_former_history_share
AFTER INSERT OR UPDATE OF accepted_at ON business_service_people
FOR EACH ROW WHEN (NEW.accepted_at IS NOT NULL)
EXECUTE FUNCTION clear_former_history_share();

-- Use the same publication rules for profiles, experience cards and search.
-- The view ID opens /experience/:id. The user_id opens /people/:id and is the ID encoded in the card's profile URL.
CREATE OR REPLACE VIEW public_service_histories AS
  SELECT sp.id, sp.user_id, sp.business_id, sp.service_name
    FROM business_service_people sp
   WHERE sp.history_public AND sp.accepted_at IS NOT NULL
  UNION ALL
  SELECT f.id, f.user_id, f.business_id, COALESCE(last_work.service_name, 'Service person')
    FROM former_service_history_shares f
    JOIN LATERAL (
      SELECT w.service_name FROM service_person_work_sessions w
       WHERE w.business_id=f.business_id AND w.service_person_user_id=f.user_id
       ORDER BY w.started_at DESC, w.id LIMIT 1
    ) last_work ON true
   WHERE NOT EXISTS (
     SELECT 1 FROM business_service_people sp WHERE sp.user_id=f.user_id
       AND sp.business_id=f.business_id AND sp.accepted_at IS NOT NULL
   );

COMMIT;
