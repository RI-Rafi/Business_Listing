// Lock every assignment for the same worker in deterministic order, including
// those at other shops. Check for overlapping bookings AFTER obtaining the lock.
export async function lockCalendar(db, assignmentId) {
  await db.query(
    `SELECT id FROM business_service_people
      WHERE user_id=(SELECT user_id FROM business_service_people WHERE id=$1)
      ORDER BY id FOR UPDATE`, [assignmentId]);
}

export async function recordRejection(db, pair) {
  // An elapsed wait permits another attempt but keeps the escalation level.
  const { rows: [penalty] } = await db.query(
    `INSERT INTO service_booking_cooldowns AS c (assignment_id,customer_id,minutes,blocked_until)
     VALUES ($1,$2,2,clock_timestamp()+interval '2 minutes')
     ON CONFLICT (assignment_id,customer_id) DO UPDATE
     SET minutes=LEAST(30, CASE WHEN c.minutes=2 THEN 5 ELSE c.minutes+5 END),
         blocked_until=clock_timestamp()+
           LEAST(30, CASE WHEN c.minutes=2 THEN 5 ELSE c.minutes+5 END)*interval '1 minute'
     RETURNING minutes,blocked_until`, pair);
  return penalty;
}

// Used for immediate requests, subscription bookings and timer adjustments.
// An unattended accepted appointment stops holding the seat after ten minutes.
export const conflictsNow = duration => `EXISTS (
  SELECT 1 FROM advance_service_bookings a
  JOIN business_service_people other ON other.id=a.service_person_id
  WHERE other.user_id=sp.user_id AND a.status='accepted'
    AND a.starts_at < statement_timestamp()+${duration}
    AND LEAST(a.ends_at,a.starts_at+interval '10 minutes')>statement_timestamp()
)`;
