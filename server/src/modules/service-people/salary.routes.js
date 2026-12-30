import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { contactFields, demoPayment } from '../payments/payment-fields.js';
import { sandboxRoutes } from '../payments/sandbox.routes.js';
import { startSalaryPayment, usesTestbox } from '../payments/sslcommerz.js';
import { setTestBalance, createSalaryPayment, findSalaryAttempt, finishSandbox, paymentHistory, quoteSalary } from './salary.js';

const router = Router();
router.get('/mine', requireAuth, async (req, res) => {
  const data = await paymentHistory(req.user.sub, false);
  res.set('Cache-Control', 'private, no-store').json({ data });
});

const target = z.object({
  businessId: z.guid(), workerId: z.guid(),
  month: z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/),
});
const salary = target.extend({
  testId: z.guid().optional(), through: z.iso.datetime().optional(),
  expectedAmount: z.int().positive(), expectedEarned: z.int().positive(),
});
const hosted = { method: z.literal('sslcommerz'), billing: z.object(contactFields).optional() };
const hasBilling = input => input.method !== 'sslcommerz' || usesTestbox() || input.billing;
// Each method has its own required fields. For cash the owner must explicitly confirm payment.
const checkout = z.discriminatedUnion('method', [
  salary.extend({ method: z.literal('cash'), confirmed: z.literal(true) }),
  salary.extend({ method: z.literal('demo'), demo: demoPayment }),
  salary.extend(hosted),
]).refine(hasBilling);

// PUT /test-balance changes the displayed test amount. POST / below starts the payment.
const testBalance = target.extend({ amount: z.int().positive().max(50_000_000).nullable() }); // poisha
router.put('/test-balance', requireAuth, validate(z.object({ body: testBalance })), async (req, res) => {
  await setTestBalance(req.user.sub, req.validated.body);
  res.sendStatus(204);
});

router.post('/quote', requireAuth, validate(z.object({ body: target })), async (req, res) => {
  const quote = await quoteSalary(req.user.sub, req.validated.body);
  res.set('Cache-Control', 'private, no-store').json(quote);
});

router.post('/', requireAuth, validate(z.object({ body: checkout })), async (req, res) => {
  const input = req.validated.body;
  const { payment, shop } = await createSalaryPayment(req.user.sub, input);
  const { id, status } = payment;
  if (!payment.gateway_tran_id) return res.status(201).json({ id, status });
  try {
    const gatewayUrl = await startSalaryPayment(payment, shop, input.billing);
    res.status(201).json({ id, gatewayUrl });
  } catch {
    await finishSandbox(payment, { status: 'failed' });
    res.status(502).json({ message: 'Could not open SSLCommerz. Please try again.' });
  }
});

function redirect(res, payment) {
  const url = new URL('/listings', env.CLIENT_URL);
  if (payment) {
    url.pathname = '/businesses/' + payment.business_id + '/employees';
    url.search = new URLSearchParams({ person: payment.worker_id, month: payment.work_month, paymentId: payment.id });
    url.hash = 'salary';
  }
  res.redirect(303, url.toString());
}

// Reuse the order verification code with salary-specific lookup, receipt and redirect functions.
router.use(sandboxRoutes({ lookup: findSalaryAttempt, finish: finishSandbox, redirect }));

export default router;
