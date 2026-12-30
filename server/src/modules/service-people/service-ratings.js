import { query } from '../../config/database.js';
import { finishExpired } from './work-history.js';

export async function receivedServices(req, res) {
  // A service timer can finish even while the worker and shop are offline.
  await finishExpired('customer_id', req.user.sub);
  const { rows } = await query(
    // Match the session to the signed-in customer, so a worker cannot review their own service.
    `SELECT w.id, w.service_name, w.ended_at, w.rating, b.name AS business,
            u.full_name AS worker, u.id AS worker_id
       FROM service_person_work_sessions w
       JOIN businesses b ON b.id=w.business_id
       JOIN users u ON u.id=w.service_person_user_id
      WHERE w.customer_user_id=$1 AND w.work_type='service'
        AND w.service_person_user_id<>$1 AND w.ended_at<=statement_timestamp()
      ORDER BY w.rating IS NULL DESC, w.ended_at DESC, w.id`, [req.user.sub],
  );
  res.set('Cache-Control', 'private, no-store').json({ data: rows });
}

export async function rateService(req, res) {
  // Checking ownership and the existing score in the UPDATE also prevents
  // two tabs from rating the same session or overwriting a submitted score.
  const { rows } = await query(
    `UPDATE service_person_work_sessions SET rating=$3
      WHERE id=$1 AND customer_user_id=$2 AND service_person_user_id<>$2
        AND work_type='service' AND ended_at<=statement_timestamp() AND rating IS NULL
      RETURNING id, rating`,
    [req.params.id, req.user.sub, req.validated.body.rating],
  );
  // Zero updated rows means the session was already rated or ineligible. Return 409 without exposing another customer's record.
  if (!rows.length) return res.status(409).json({ message: 'This service is unavailable or already rated. Refresh to see your services.' });
  res.json(rows[0]);
}
