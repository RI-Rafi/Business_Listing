import { pool, query } from '../../config/database.js';
import { localDate, workReport, workThrough } from './work-report.js';
import { paymentHistory, salaryBalance, testBalances } from './salary.js';

// The shop and My Services refresh timers too. A history visit must also
// finish expired work, even if neither screen has been open since the job.
export async function finishExpired(column, id) {
  await query(
    `UPDATE business_service_people SET status='available'
     WHERE ${column}=$1 AND status='busy' AND status_until<=statement_timestamp()`, [id],
  );
}

export async function changeDuty(req, res) {
  const { duty } = req.validated.body;
  await finishExpired('user_id', req.user.sub);
  const result = await query(
    `UPDATE business_service_people sp SET duty_kind=$1,
       status=CASE WHEN sp.status='absent' THEN 'available' ELSE sp.status END
      FROM businesses b
      WHERE sp.id=$2 AND sp.user_id=$3 AND sp.accepted_at IS NOT NULL
        AND (sp.status IN ('available','absent') OR (sp.status='booked' AND $1='store')) AND b.id=sp.business_id
        AND (b.status='active' OR $1::text IS NULL)
        AND sp.duty_kind IS DISTINCT FROM $1
      RETURNING sp.duty_kind, sp.duty_started_at`,
    [duty, req.params.id, req.user.sub],
  );
  if (!result.rowCount) return res.status(409).json({ message: 'Check your shift. Resolve any booking and finish service before clocking out.' });
  res.json(result.rows[0]);
}

// The worker may change only their own accepted assignment. history_public starts false in 020_service_history.sql.
export async function setVisibility(req, res) {
  const result = await query(
    `UPDATE business_service_people SET history_public=$1
     WHERE id=$2 AND user_id=$3 AND accepted_at IS NOT NULL RETURNING history_public`,
    [req.validated.body.visible, req.params.id, req.user.sub],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'Assignment not found.' });
  res.json(result.rows[0]);
}

// A former worker has a work record but no seat ID. Only their own finished
// work can be shared, and an accepted seat always uses its existing switch.
export async function setFormerVisibility(req, res) {
  const params = [req.user.sub, req.params.businessId];
  if (!req.validated.body.visible) {
    await query('DELETE FROM former_service_history_shares WHERE user_id=$1 AND business_id=$2', params);
    return res.json({ history_public: false, experience_id: null });
  }
  const { rows } = await query(
    `INSERT INTO former_service_history_shares(user_id, business_id)
     SELECT $1, $2
      WHERE EXISTS (SELECT 1 FROM service_person_work_sessions
                     WHERE service_person_user_id=$1 AND business_id=$2 AND ended_at<=statement_timestamp())
        AND NOT EXISTS (SELECT 1 FROM business_service_people
                         WHERE user_id=$1 AND business_id=$2 AND accepted_at IS NOT NULL)
     ON CONFLICT (user_id,business_id) DO UPDATE SET business_id=EXCLUDED.business_id
     RETURNING id`, params,
  );
  if (!rows.length) return res.status(404).json({ message: 'Former work history unavailable. Refresh your service history.' });
  res.json({ history_public: true, experience_id: rows[0].id });
}

// Card ratings use this worker's sessions at one shop. Skip unrated sessions and round the mean to one decimal.
function ratingSummary(sessions = []) {
  const scores = sessions.filter(row => row.rating != null);
  const count = scores.length;
  const total = scores.reduce((sum, row) => sum + row.rating, 0);
  return { count, average: count ? Math.round(total * 10 / count) / 10 : null };
}

// The experience ID must exist in public_service_histories (026_public_work_history.sql). An unshared link returns 404.
export async function publicExperience(req, res) {
  // Only completed work, with no salary, contact, customer or shift details.
  const { rows } = await query(
    `SELECT b.name AS business, u.id AS user_id, u.full_name AS name, sp.service_name AS role, w.rating,
            w.work_type, w.service_name, w.started_at, COALESCE(w.worked_seconds,w.worked_minutes*60) AS seconds
       FROM public_service_histories sp JOIN businesses b ON b.id=sp.business_id
       JOIN users u ON u.id=sp.user_id
       LEFT JOIN service_person_work_sessions w
         ON w.business_id=b.id AND w.service_person_user_id=sp.user_id
      WHERE sp.id=$1 AND b.status='active' AND u.is_active
      ORDER BY w.started_at DESC`, [req.params.id],
  );
  if (!rows.length) return res.status(404).json({ message: 'This service history is private or unavailable.' });
  const { name, user_id, business, role } = rows[0];
  // Count customer services as jobs. Total time also includes completed store and selling shifts.
  const jobs = rows.filter(r => r.work_type === 'service').map(r => ({
    date: localDate(r.started_at), role: r.service_name || role, seconds: r.seconds,
  }));
  res.set('Cache-Control', 'no-store').json({
    name, user_id, business, role, jobs, ratings: ratingSummary(rows), seconds: rows.reduce((sum, row) => sum + row.seconds, 0),
  });
}

// Include former staff with recorded work, even after a seat is freed.
async function records(id, owner, ownerId) {
  const scope = owner ? 'business_id' : 'user_id';
  await finishExpired(scope, id);
  // Read the worker's clock and saved sessions in a single database snapshot.
  // A clock-out between separate reads could otherwise count the same shift twice.
  const { rows: people } = await query(
    `WITH staff AS (
       SELECT business_id, user_id FROM business_service_people WHERE ${scope}=$1 AND accepted_at IS NOT NULL
       UNION
       SELECT business_id, service_person_user_id FROM service_person_work_sessions
       WHERE ${owner ? 'business_id' : 'service_person_user_id'}=$1
     )
     SELECT statement_timestamp() AS as_of,b.id AS business_id,b.name AS business,b.status AS business_status,
            u.id AS user_id,u.full_name AS name,sp.id,sp.service_name AS role,sp.accepted_at,
            sp.status,sp.status_until,sp.duty_kind,sp.duty_started_at,sp.service_started_at,sp.booking_accepted_at,
            ${owner ? 'u.email,sp.hourly_wage' : `
              COALESCE(sp.history_public, f.id IS NOT NULL) AS history_public,
              COALESCE(sp.id, f.id) AS experience_id`},
            (SELECT json_agg(period) FROM (
               SELECT started_at,ended_at,worked_minutes,worked_seconds,service_name,work_type,booking_accepted_at,rating
                      ${owner ? ',hourly_wage,customer_name' : ''}
               FROM service_person_work_sessions
               WHERE business_id=s.business_id AND service_person_user_id=s.user_id ORDER BY started_at DESC
            ) period) AS sessions
       FROM staff s JOIN users u ON u.id=s.user_id JOIN businesses b ON b.id=s.business_id
       LEFT JOIN business_service_people sp ON sp.business_id=s.business_id AND sp.user_id=s.user_id
         AND sp.accepted_at IS NOT NULL
       ${owner ? '' : 'LEFT JOIN former_service_history_shares f ON f.business_id=s.business_id AND f.user_id=s.user_id'}
       ORDER BY b.name,u.full_name`, [id],
  );
  const payments = await paymentHistory(id, owner);
  const tests = owner ? await testBalances(pool, id, ownerId) : [];
  return people.map(({ sessions, ...person }) => {
    const now = person.as_of;
    const work = workThrough(sessions ?? [], person, now);
    const role = person.role || sessions?.[0]?.service_name || 'Service person';
    // ExperienceCard.jsx displays finished work. The personal dashboard can also show time from a running shift.
    const finishedSeconds = work.reduce((sum, row) =>
      row.active ? sum : sum + (row.worked_seconds ?? row.worked_minutes * 60), 0);
    const receipts = payments.filter(p => p.worker_id === person.user_id && p.business_id === person.business_id);
    const balances = tests.filter(t => t.workerId === person.user_id);
    const report = workReport(work, now, owner, [...receipts.map(p => p.work_month), ...balances.map(t => t.month)]);
    for (const month of report.months) {
      month.payments = receipts.filter(p => p.work_month === month.key);
      if (owner) {
        month.salary = salaryBalance(month.pay, month.payments);
        month.salary.test = balances.find(t => t.month === month.key);
      }
    }
    return { ...person, role, finishedSeconds, ratings: ratingSummary(sessions ?? []), ...report };
  });
}

export async function myHistory(req, res) {
  res.set('Cache-Control', 'private, no-store').json({ data: await records(req.user.sub, false) });
}

export async function employeeRecords(req, res) {
  const { businessId } = req.params;
  const { rows: [business] } = await query(
    `SELECT b.name FROM businesses b JOIN users u ON u.id=b.owner_id
      WHERE b.id=$1 AND b.owner_id=$2 AND u.is_active`, [businessId, req.user.sub],
  );
  if (!business) return res.status(404).json({ message: 'Business not found.' });
  res.set('Cache-Control', 'private, no-store').json({ business: business.name, data: await records(businessId, true, req.user.sub) });
}
