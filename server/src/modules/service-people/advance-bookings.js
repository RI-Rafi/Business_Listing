import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';
import { lockCalendar, recordRejection } from './booking-policy.js';

const router = Router();
router.use(requireAuth, (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const details = `SELECT a.*, statement_timestamp() AS database_time, sp.user_id AS provider_id, sp.business_id, sp.service_name,
    b.name AS business, b.status AS business_status, u.full_name AS customer, p.full_name AS provider,
    LEAST(a.ends_at,a.starts_at+interval '10 minutes') AS arrive_by
  FROM advance_service_bookings a
  JOIN business_service_people sp ON sp.id=a.service_person_id
  JOIN businesses b ON b.id=sp.business_id
  JOIN users u ON u.id=a.customer_id JOIN users p ON p.id=sp.user_id`;

const printTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short',
});

async function notify(writer, row, title, audience = 'both') {
  const when = printTime.format(row.starts_at);
  const data = { appointmentId: row.id, businessId: row.business_id, startsAt: row.starts_at };
  const send = (userId, message) => writer.createNotification({
    userId, type: 'advance_booking', title, data,
    message: message.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  });
  if (audience !== 'provider') await send(row.customer_id,
    `Your ${row.service_name} appointment with ${row.provider} at ${row.business} · ${when} (Dhaka).`);
  if (audience !== 'customer') await send(row.provider_id,
    `${row.service_name} with ${row.customer} at ${row.business} · ${when} (Dhaka).`);
}

function conflict(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

// Only time ranges leave the calendar endpoint. Never disclose other customers.
router.get('/availability/:id', validate(z.object({ params: z.object({ id: z.guid() }) })), async (req, res) => {
  const { rows: [calendar] } = await query(
    `SELECT statement_timestamp() AS now, sp.service_duration_minutes AS duration,
      (SELECT json_agg(json_build_object('start',a.starts_at,'end',a.ends_at) ORDER BY a.starts_at)
         FROM advance_service_bookings a JOIN business_service_people other ON other.id=a.service_person_id
        WHERE other.user_id=sp.user_id AND a.status='accepted'
          AND LEAST(a.ends_at,a.starts_at+interval '10 minutes')>statement_timestamp()) AS reserved,
      (SELECT status_until FROM business_service_people w WHERE w.user_id=sp.user_id AND w.status='busy'
        AND w.status_until>statement_timestamp()) AS busy_until
     FROM business_service_people sp JOIN businesses b ON b.id=sp.business_id
     WHERE sp.id=$1 AND sp.accepted_at IS NOT NULL AND b.status='active'`, [req.params.id]);
  if (!calendar) return res.status(404).json({message:'Service unavailable.'});
  res.json(calendar);
});

router.get('/mine', async (req, res) => {
  const { rows } = await query(
    `${details} WHERE (a.customer_id=$1 OR sp.user_id=$1) AND b.status='active'
       AND ((a.status='pending' AND a.expires_at>statement_timestamp())
         OR (a.status='accepted' AND LEAST(a.ends_at,a.starts_at+interval '10 minutes')>statement_timestamp())
         OR a.status='in_progress')
       ORDER BY a.starts_at`, [req.user.sub]);
  res.json({ data: rows.map(({ database_time, ...row }) => ({ ...row, isProvider: row.provider_id===req.user.sub })),
    serverTime: rows[0]?.database_time.getTime() ?? Date.now() });
});

async function checkSlot(db, provider, customer, start, end) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM business_service_people sp
      WHERE sp.user_id=$1 AND (
        (sp.status='busy' AND sp.status_until>$3) OR
        (sp.status='booked' AND (sp.booking_accepted_at IS NOT NULL OR sp.booking_expires_at>now())
           AND now()+sp.service_duration_minutes*interval '1 minute'>$3))
      UNION ALL
      SELECT 1 FROM advance_service_bookings a JOIN business_service_people sp ON sp.id=a.service_person_id
       WHERE (sp.user_id=$1 OR a.customer_id=$2) AND a.status='accepted'
         AND a.starts_at<$4 AND a.ends_at>$3
         AND a.starts_at+interval '10 minutes'>statement_timestamp()
      LIMIT 1`, [provider, customer, start, end]);
  if (rowCount) conflict('This time overlaps another service. Choose a different time.');
}

router.post('/', validate(z.object({ body: z.strictObject({
  personId: z.guid(), startsAt: z.iso.datetime({offset:true}),
}) })), async (req, res) => {
  const { personId, startsAt } = req.validated.body;
  const customer = req.user.sub;
  const result = await withNotificationTransaction(async (db, writer) => {
    await lockCalendar(db, personId);
    const { rows: [seat] } = await db.query(
      `SELECT sp.user_id, b.id AS business_id, sp.service_name,
         $3::timestamptz + sp.service_duration_minutes * interval '1 minute' AS ends_at,
         $3::timestamptz >= statement_timestamp()+interval '30 minutes'
           AND ($3::timestamptz AT TIME ZONE 'Asia/Dhaka')::date <
             (statement_timestamp() AT TIME ZONE 'Asia/Dhaka')::date+3 AS valid_time,
         EXISTS(SELECT 1 FROM service_booking_cooldowns WHERE assignment_id=sp.id
           AND customer_id=$2 AND blocked_until>statement_timestamp()) AS blocked
       FROM business_service_people sp JOIN businesses b ON b.id=sp.business_id
       JOIN users p ON p.id=sp.user_id AND p.is_active
       WHERE sp.id=$1 AND b.status='active' AND sp.accepted_at IS NOT NULL
         AND sp.user_id<>$2 AND b.owner_id<>$2`, [personId, customer, startsAt]);
    if (!seat) conflict('Choose another active service person.');
    if (!seat.valid_time || Date.parse(startsAt)%60000) conflict('Select a time at least 30 minutes ahead within the three displayed dates.');
    if (seat.blocked) conflict('Wait for your booking cooldown to end.');
    await checkSlot(db, seat.user_id, customer, startsAt, seat.ends_at);
    await db.query(`UPDATE advance_service_bookings SET status='expired'
      WHERE service_person_id=$1 AND customer_id=$2 AND status='pending' AND expires_at<=statement_timestamp()`,
      [personId,customer]);
    const { rows: [created] } = await db.query(
      `INSERT INTO advance_service_bookings(service_person_id,customer_id,starts_at,ends_at,expires_at)
       VALUES ($1,$2,$3,$4,LEAST($3::timestamptz,statement_timestamp()+interval '30 minutes'))
       ON CONFLICT DO NOTHING RETURNING id`, [personId, customer, startsAt, seat.ends_at]);
    if (!created) conflict('You already have a pending request with this service person. Manage it in My Services.');
    const {rows:[row]} = await db.query(details+' WHERE a.id=$1',[created.id]);
    await notify(writer, row, 'New advance booking request', 'provider');
    return created;
  });
  res.status(201).json(result);
});

router.patch('/:id/:action', validate(z.object({ params: z.object({
  id: z.guid(), action: z.enum(['accept','reject','cancel','start']),
}) })), async (req,res) => {
  const { id, action } = req.params;
  const user = req.user.sub;
  await withNotificationTransaction(async (db,writer) => {
    const {rows:[target]} = await db.query(
      `SELECT a.service_person_id FROM advance_service_bookings a JOIN business_service_people sp ON sp.id=a.service_person_id
       WHERE a.id=$1 AND (sp.user_id=$2 OR ($3='cancel' AND a.customer_id=$2))`,[id,user,action]);
    if (!target) throw Object.assign(new Error('Appointment not found.'),{status:404});
    await lockCalendar(db,target.service_person_id);
    const {rows:[row]} = await db.query(details+' WHERE a.id=$1 FOR UPDATE OF a',[id]);
    if (!row || row.business_status!=='active') conflict('Appointment unavailable.');
    const now = row.database_time;
    const pending = row.status==='pending' && row.expires_at>now;
    const confirmed = row.status==='accepted' && row.arrive_by>now;
    const pair = [row.service_person_id,row.customer_id];
    if (action==='cancel' && (pending || confirmed)) {
      await db.query("UPDATE advance_service_bookings SET status='cancelled' WHERE id=$1",[id]);
      await notify(writer,row,'Appointment cancelled');
    } else if (action==='reject' && pending) {
      await db.query("UPDATE advance_service_bookings SET status='rejected' WHERE id=$1",[id]);
      const { minutes } = await recordRejection(db,pair);
      await notify(writer,row,`Request declined · retry in ${minutes} minutes`,'customer');
    } else if (action==='accept' && pending) {
      // Serialize competing approvals for the same customer at different shops.
      await db.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[row.customer_id]);
      await checkSlot(db,user,row.customer_id,row.starts_at,row.ends_at);
      const accepted = await db.query(`UPDATE advance_service_bookings SET status='accepted',accepted_at=clock_timestamp()
        WHERE id=$1 AND expires_at>clock_timestamp()`,[id]);
      if (!accepted.rowCount) conflict('The request expired.');
      await db.query('DELETE FROM service_booking_cooldowns WHERE assignment_id=$1 AND customer_id=$2',pair);
      await notify(writer,row,'Appointment confirmed');
    } else if (action==='start' && confirmed && now>=row.starts_at) {
      // Starting the existing timer pauses store pay and preserves ratings/history.
      await db.query(`UPDATE business_service_people SET status='available'
        WHERE id=$1 AND status='busy' AND status_until<=statement_timestamp()`,[row.service_person_id]);
      // A walk-in accepted earlier can still be waiting for arrival. Never
      // interrupt a running timer, but give a due appointment priority.
      const { rows: [waiting] } = await db.query(
        "SELECT customer_id FROM business_service_people WHERE id=$1 AND status='booked'", [row.service_person_id]);
      const started = await db.query(
        `UPDATE business_service_people SET status='busy',customer_id=$2,status_until=$3,
           service_started_at=statement_timestamp(),booking_accepted_at=$4,booking_id=NULL,booking_expires_at=NULL
         WHERE id=$1 AND user_id=$5 AND accepted_at IS NOT NULL AND duty_kind='store'
           AND status IN ('available','booked') AND statement_timestamp()<$6`,
        [...pair,row.ends_at,row.accepted_at,user,row.arrive_by]);
      if (!started.rowCount) conflict('Clock in and finish any current service before starting this appointment.');
      if (waiting?.customer_id && waiting.customer_id!==row.customer_id) {
        await writer.createNotification({
          userId:waiting.customer_id, type:'service_booking_cancelled', title:'Walk-in booking cancelled',
          message:'A confirmed appointment has started. Please select another time or service person.',
          data:{businessId:row.business_id,servicePersonId:row.service_person_id},
        });
      }
      await db.query("UPDATE advance_service_bookings SET status='in_progress' WHERE id=$1",[id]);
    } else conflict('This action is no longer available. Refresh your appointments.');
  });
  res.json({ok:true});
});

// Reuse the reminder loop. Each transition and both inbox writes commit together.
export async function processAppointmentAlerts() {
  return withNotificationTransaction(async (db,writer) => {
    await db.query(`UPDATE business_service_people sp SET status='available'
      WHERE sp.status='busy' AND sp.status_until<=statement_timestamp()
        AND EXISTS (SELECT 1 FROM advance_service_bookings a
                    WHERE a.service_person_id=sp.id AND a.status='in_progress')`);
    const {rows} = await db.query(
      `${details} WHERE (a.status='pending' AND a.expires_at<=statement_timestamp()) OR
        (a.status='accepted' AND (a.starts_at+interval '10 minutes'<=statement_timestamp() OR a.ends_at<=statement_timestamp()
          OR (a.starts_at<=statement_timestamp() AND a.due_notification_sent_at IS NULL)
          OR (a.starts_at<=statement_timestamp()+interval '15 minutes' AND a.reminder_sent_at IS NULL)))
       ORDER BY a.starts_at LIMIT 20 FOR UPDATE OF a SKIP LOCKED`);
    for (const row of rows) {
      if (row.status==='pending' || row.business_status!=='active') {
        await db.query("UPDATE advance_service_bookings SET status='expired' WHERE id=$1",[row.id]);
      } else if (row.arrive_by<=row.database_time) {
        await db.query("UPDATE advance_service_bookings SET status='no_show' WHERE id=$1",[row.id]);
      } else if (row.starts_at<=row.database_time) {
        await db.query(`UPDATE advance_service_bookings SET due_notification_sent_at=now(),
          reminder_sent_at=COALESCE(reminder_sent_at,now()) WHERE id=$1`,[row.id]);
        await notify(writer,row,'Your appointment starts now');
      } else {
        await db.query('UPDATE advance_service_bookings SET reminder_sent_at=now() WHERE id=$1',[row.id]);
        await notify(writer,row,'Appointment reminder · within 15 minutes');
      }
    }
    return rows.length===20;
  });
}

export default router;
