import { randomBytes } from 'node:crypto';
import { pool } from '../../config/database.js';
import { withNotificationTransaction } from '../notifications/notification.service.js';
import { onlineMode, onlineUnavailable, usesTestbox } from '../payments/sslcommerz.js';
import { localDate, workReport, workThrough } from './work-report.js';

const poisha = amount => Math.round(Number(amount) * 100);
const taka = amount => (amount / 100).toFixed(2);

function reject(message, status = 409) {
  throw Object.assign(new Error(message), { status });
}

// Only cash settles real wages. Track successful tests separately so the
// owner can try checkout once, then still record the actual cash payment.
export function salaryBalance(earned, attempts) {
  let paid = 0, tested = 0;
  for (const row of attempts) {
    if (row.custom_demo) continue;
    if (row.status === 'paid') paid += poisha(row.total);
    if (row.status === 'simulated') tested = Math.max(tested, poisha(row.earned));
  }
  // Keep these amounts in poisha. Cash reduces due. A successful test reduces only what can be tested again.
  const due = Math.max(0, earned - paid);
  const onlineDue = Math.max(0, earned - Math.max(paid, tested));
  return {
    paid, due, onlineDue, onlineMode: onlineMode(), testbox: usesTestbox(),
    onlineUnavailable: onlineDue ? onlineUnavailable(taka(onlineDue)) : 'These earnings have already been covered.',
  };
}

export async function paymentHistory(id, owner) {
  const scope = owner ? 'business_id=$1' : "worker_id=$1 AND status IN ('paid','simulated')";
  const payments = `SELECT id, business_id, worker_id, work_month, total, method, demo_channel, status, updated_at, false AS custom_demo
            ${owner ? ', earned' : ''}
     FROM salary_payments WHERE ${scope}
     UNION ALL
     SELECT id, business_id, worker_id, work_month, total,
            CASE WHEN gateway_tran_id IS NULL THEN 'demo' ELSE 'sslcommerz' END,
            demo_channel, status, COALESCE(updated_at, created_at), true
            ${owner ? ', NULL' : ''}
     FROM salary_demos WHERE ${scope}`;
  // Receipts follow the worker's account even if the business later frees their seat.
  const history = owner ? payments :
    `SELECT p.*, b.name AS business, u.full_name AS name
       FROM (${payments}) p JOIN businesses b ON b.id=p.business_id
       JOIN users u ON u.id=p.worker_id AND u.is_active`;
  const { rows } = await pool.query(history + ' ORDER BY updated_at DESC, id DESC', [id]);
  return rows.map(payment => ({
    ...payment, paid_at: ['paid', 'simulated'].includes(payment.status) ? payment.updated_at : null,
  }));
}

// A completed attempt creates the employee notification. The timestamp is the receipt time shown by PaymentTime.jsx.
async function notify(writer, payment, businessName) {
  const cash = payment.status === 'paid';
  await writer.createNotification({
    userId: payment.worker_id, type: 'salary_payment',
    title: cash ? 'Cash salary recorded' : payment.gateway_val_id ? 'Salary paid in sandbox' : 'Salary payment simulated',
    message: `${payment.work_month} · ৳${payment.total}. ` + (cash
      ? 'Your employer recorded a cash payment. Contact the owner if you have not received it.'
      : payment.custom_demo ? 'Custom test amount. No wages were transferred.'
        : 'Test receipt only. No wages were transferred.'),
    data: {
      businessName, businessId: payment.business_id, month: payment.work_month,
      paidAt: payment.updated_at ?? payment.created_at, testPayment: !cash,
    },
  });
}

// Keep the test setting separate from actual earnings and from completed receipts.
export async function testBalances(db, businessId, ownerId, workerId = null, month = null) {
  const { rows } = await db.query(
    `SELECT t.id, t.worker_id, t.work_month, t.total, t.payment_id, d.status
       FROM salary_test_balances t LEFT JOIN salary_demos d ON d.id=t.payment_id
       WHERE t.business_id=$1 AND t.owner_id=$2
         AND ($3::uuid IS NULL OR t.worker_id=$3) AND ($4::text IS NULL OR t.work_month=$4)`,
    [businessId, ownerId, workerId, month],
  );
  return rows.map(t => ({
    id: t.id, workerId: t.worker_id, month: t.work_month, amount: poisha(t.total),
    paymentId: t.payment_id, paid: t.status === 'simulated',
  }));
}

// Supersede an unfinished gateway session only when replacing it. A late
// callback cannot turn that old session into a second successful payment.
async function retireTestAttempt(db, keys) {
  await db.query(
    `UPDATE salary_demos SET status='cancelled', updated_at=statement_timestamp()
       WHERE status='pending' AND id=(SELECT payment_id FROM salary_test_balances
         WHERE business_id=$1 AND owner_id=$2 AND worker_id=$3 AND work_month=$4)`, keys,
  );
}

export function setTestBalance(ownerId, { businessId, workerId, month, amount }) {
  if (amount !== null && !onlineMode()) reject('Test payments are unavailable.', 403);
  if (month > localDate(new Date()).slice(0, 7)) reject('Choose the current month or an earlier one.', 400);
  return withNotificationTransaction(async db => {
    const keys = [businessId, ownerId, workerId, month];
    const shop = await db.query(
      `SELECT b.id FROM businesses b JOIN users u ON u.id=b.owner_id
         WHERE b.id=$1 AND b.owner_id=$2 AND u.is_active AND ($3::uuid IS NULL OR EXISTS (
           SELECT 1 FROM business_service_people sp WHERE sp.business_id=b.id
             AND sp.user_id=$3 AND sp.accepted_at IS NOT NULL
         )) FOR UPDATE OF b`, [businessId, ownerId, amount === null ? null : workerId],
    );
    if (!shop.rowCount) reject('Accepted employee not found.', 404);
    await retireTestAttempt(db, keys);
    if (amount === null) {
      await db.query(
        'DELETE FROM salary_test_balances WHERE business_id=$1 AND owner_id=$2 AND worker_id=$3 AND work_month=$4',
        keys,
      );
    } else {
      await db.query(
        `INSERT INTO salary_test_balances (business_id, owner_id, worker_id, work_month, total)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (business_id,worker_id,work_month,owner_id)
           DO UPDATE SET id=EXCLUDED.id, total=EXCLUDED.total, payment_id=NULL`, [...keys, taka(amount)],
      );
    }
  });
}

// The review and final write use the same cutoff. Extra seconds worked while
// confirming belong to the next payment, even if the employee clocks out.
async function calculateSalary(db, ownerId, { businessId, workerId, month, through }, lock) {
  const { rows: [shop] } = await db.query(
    `SELECT b.name, u.full_name, u.email, statement_timestamp() AS as_of,
            (SELECT full_name FROM users WHERE id=$3) AS employee, sp.id AS assignment_id,
            sp.status, sp.status_until, sp.duty_kind, sp.duty_started_at, sp.service_started_at, sp.hourly_wage,
            (SELECT json_agg(period) FROM (
               SELECT started_at, ended_at, worked_seconds, worked_minutes, hourly_wage
               FROM service_person_work_sessions WHERE business_id=b.id AND service_person_user_id=$3
                 AND ended_at >= ($4::date::timestamp AT TIME ZONE 'Asia/Dhaka')
                 AND started_at < (($4::date + INTERVAL '1 month') AT TIME ZONE 'Asia/Dhaka')
            ) period) AS sessions
       FROM businesses b JOIN users u ON u.id=b.owner_id
       LEFT JOIN business_service_people sp ON sp.business_id=b.id AND sp.user_id=$3 AND sp.accepted_at IS NOT NULL
       WHERE b.id=$1 AND b.owner_id=$2 AND u.is_active ${lock ? 'FOR UPDATE OF b' : ''}`,
    [businessId, ownerId, workerId, month + '-01'],
  );
  if (!shop) reject('Business not found.', 404);
  const cutoff = through ? new Date(through) : shop.as_of;
  if (cutoff > shop.as_of || month > localDate(cutoff).slice(0, 7)) reject('Choose a valid pay period.', 400);
  if (lock) await retireTestAttempt(db, [businessId, ownerId, workerId, month]);
  const [test] = await testBalances(db, businessId, ownerId, workerId, month);
  const details = { employee: shop.employee, business: shop.name, through: cutoff };
  if (test) {
    if (!shop.assignment_id || !onlineMode()) reject('Switch back to the calculated salary to continue.');
    if (test.paid) reject('This test balance has already been paid.');
    return { shop, quote: {
      ...details, testId: test.id, earned: test.amount, ...salaryBalance(test.amount, []),
    } };
  }
  // workThrough includes active work up to the cutoff. workReport groups the resulting seconds by Dhaka day and month.
  const work = workThrough(shop.sessions ?? [], shop, cutoff);
  const period = workReport(work, cutoff, true).months.find(m => m.key === month);
  if (!period?.pay) reject('No earnings to pay for this month yet.');
  if (lock) {
    await db.query(
      `UPDATE salary_payments SET status='cancelled',updated_at=statement_timestamp()
        WHERE business_id=$1 AND worker_id=$2 AND work_month=$3 AND status='pending'`,
      [businessId, workerId, month],
    );
  }
  const { rows: attempts } = await db.query(
    `SELECT total, earned, status FROM salary_payments
     WHERE business_id=$1 AND worker_id=$2 AND work_month=$3`, [businessId, workerId, month],
  );
  const balance = salaryBalance(period.pay, attempts);
  if (!balance.due) reject('These earnings have already been paid. Refresh employee records.');
  const running = month === localDate(cutoff).slice(0, 7) && work.some(row => row.active);
  const quote = { ...details, earned: period.pay, seconds: period.seconds, running, ...balance };
  return { shop, quote };
}

export async function quoteSalary(ownerId, input) {
  const { quote } = await calculateSalary(pool, ownerId, input, false);
  return quote;
}

export function createSalaryPayment(ownerId, input) {
  const { businessId, workerId, month, method, demo } = input;
  return withNotificationTransaction(async (db, writer) => {
    // Serialize payments before checking the latest amount already paid.
    const { shop, quote: balance } = await calculateSalary(db, ownerId, input, true);
    const { earned } = balance;
    // Recompute the amount under the lock. A stale checkout or a replaced test balance is rejected with HTTP 409.
    const amount = method === 'cash' ? balance.due : balance.onlineDue;
    if (!amount || amount !== input.expectedAmount || earned !== input.expectedEarned || balance.testId !== input.testId) {
      reject('The balance changed. Refresh employee records and check the amount.');
    }
    if (method !== 'cash') {
      if (method !== balance.onlineMode) reject('The online option changed. Refresh employee records.');
      if (balance.onlineUnavailable) reject(balance.onlineUnavailable);
    }

    const gatewayId = method === 'sslcommerz' ? randomBytes(15).toString('hex') : null;
    // Custom amounts go to salary_demos even when testing cash. They never reduce the calculated wage balance.
    if (balance.testId) {
      const channel = gatewayId ? 'SSLCommerz' : method === 'cash' ? 'Cash salary' : demo.channel;
      const status = gatewayId ? 'pending' : demo?.outcome ?? 'simulated';
      const { rows: [payment] } = await db.query(
        `INSERT INTO salary_demos (business_id, owner_id, worker_id, work_month, total, demo_channel, status, gateway_tran_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *, true AS custom_demo, 'BDT' AS currency`,
        [businessId, ownerId, workerId, month, taka(amount), channel, status, gatewayId],
      );
      await db.query('UPDATE salary_test_balances SET payment_id=$1 WHERE id=$2', [payment.id, balance.testId]);
      if (status === 'simulated') await notify(writer, payment, shop.name);
      return { payment, shop };
    }
    // For calculated earnings, confirmed cash is paid immediately. SSLCommerz starts pending and finishSandbox records simulated.
    const status = method === 'cash' ? 'paid' : method === 'demo' ? demo.outcome : 'pending';
    const { rows: [payment] } = await db.query(
      `INSERT INTO salary_payments (business_id, worker_id, work_month, owner_id, earned, total,
           method, status, demo_channel, gateway_tran_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [businessId, workerId, month, ownerId, taka(earned), taka(amount), method, status, demo?.channel, gatewayId],
    );
    if (status === 'paid' || status === 'simulated') await notify(writer, payment, shop.name);
    return { payment, shop };
  });
}

export async function findSalaryAttempt({ tranId, id, userId }) {
  const where = tranId ? 'p.gateway_tran_id=$1' : 'p.id=$1 AND p.owner_id=$2 AND b.owner_id=$2';
  const fields = `p.id, p.business_id, p.worker_id, p.work_month, p.total, p.status,
                  p.gateway_tran_id, p.gateway_val_id, b.name`;
  const { rows } = await pool.query(
    `SELECT ${fields}, p.currency, false AS custom_demo
       FROM salary_payments p JOIN businesses b ON b.id=p.business_id
       WHERE p.method='sslcommerz' AND ${where}
     UNION ALL
     SELECT ${fields}, 'BDT', true
       FROM salary_demos p JOIN businesses b ON b.id=p.business_id
       WHERE p.gateway_tran_id IS NOT NULL AND ${where}`,
    tranId ? [tranId] : [id, userId],
  );
  return rows[0];
}

// Only the first verified update can send a receipt. Neither table records
// a sandbox test as cash paid.
export function finishSandbox(attempt, { status, valId }) {
  const table = attempt.custom_demo ? 'salary_demos' : 'salary_payments';
  return withNotificationTransaction(async (db, writer) => {
    const { rows: [updated] } = await db.query(
      `UPDATE ${table} SET status=$2, gateway_val_id=$3, updated_at=statement_timestamp()
       WHERE id=$1 AND status='pending' RETURNING *`, [attempt.id, valId ? 'simulated' : status, valId],
    );
    if (updated?.status === 'simulated') {
      await notify(writer, { ...updated, custom_demo: attempt.custom_demo }, attempt.name);
    }
    return updated || (await db.query(`SELECT * FROM ${table} WHERE id=$1`, [attempt.id])).rows[0];
  });
}
