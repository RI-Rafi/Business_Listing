import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { queryPayment, verifyPayment } from './sslcommerz.js';

const transactionId = z.string().regex(/^[a-f0-9]{30}$/);
const validationId = z.string().trim().min(1).max(50);

// A browser return, an IPN and a manual check can all arrive for the same
// checkout. Only the gateway can decide the outcome. The database update
// in each payment service handles concurrent deliveries.
export function sandboxRoutes({ lookup, finish, redirect }) {
  const router = Router();

  // Both checkouts reuse this function. lookup and finish select the order or salary table.
  async function reconcile(payment, valId) {
    if (payment.status !== 'pending') return payment;
    // A callback may include val_id. Manual checks look it up by tran_id first. Either path must verify success.
    const result = valId ? { valId } : await queryPayment(payment.gateway_tran_id);
    if (result.status === 'pending') return payment;
    if (result.valId && !await verifyPayment(payment, result.valId)) return payment;
    return finish(payment, result);
  }

  const byId = z.object({ params: z.object({ id: z.guid() }) });
  router.post('/:id/check', requireAuth, validate(byId), async (req, res) => {
    const payment = await lookup({ id: req.params.id, userId: req.user.sub });
    if (!payment) return res.status(404).json({ message: 'Sandbox payment not found.' });
    try {
      const { status } = await reconcile(payment);
      res.json({ status });
    } catch {
      res.status(502).json({ message: 'Could not check SSLCommerz. Try again in a moment.' });
    }
  });

  // IPN is the gateway's server-to-server notification. Only the browser return needs a redirect back to React.
  router.post(['/success', '/ipn', '/fail', '/cancel'], async (req, res) => {
    const ipn = req.path === '/ipn';
    const tran = transactionId.safeParse(req.body?.tran_id);
    const val = validationId.safeParse(req.body?.val_id);
    const negative = ['/fail', '/cancel'].includes(req.path) ||
      ['FAILED', 'CANCELLED', 'EXPIRED', 'UNATTEMPTED'].includes(req.body?.status);
    let payment;
    try {
      if (tran.success) payment = await lookup({ tranId: tran.data });
      if (payment) payment = await reconcile(payment, negative ? undefined : val.data);
    } catch {
      if (ipn) return res.sendStatus(503);
      // Return to the saved attempt so the user can check it again.
    }
    if (ipn) {
      if (!payment) return res.sendStatus(400);
      if (negative) return res.sendStatus(payment.status === 'pending' ? 503 : 200);
      return res.sendStatus(val.success && payment.gateway_val_id === val.data ? 200 : 400);
    }
    redirect(res, payment);
  });
  return router;
}
