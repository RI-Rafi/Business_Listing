import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import { useCart } from './Cart.jsx';
import PaymentSummary, { methodLabel, orderLabel, PaymentStatus } from './PaymentSummary.jsx';
import PaymentTime from './PaymentTime.jsx';

function resultTitle(payment) {
  if (payment.order_status === 'delivered') return orderLabel(payment);
  if (payment.status === 'simulated') return 'Demo order confirmed';
  if (payment.order_status === 'confirmed') return 'Order confirmed';
  if (payment.status === 'paid') return 'Stock review needed';
  if (payment.status === 'failed') return 'Payment failed';
  if (payment.status === 'cancelled') return 'Payment cancelled';
  return 'Payment pending';
}

// The browser URL is never proof of payment. Load the buyer's stored record.
export default function PaymentDetail() {
  const { removePurchased } = useCart();
  const { id: invoiceId } = useParams();
  const [params] = useSearchParams();
  const id = invoiceId || params.get('id');
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  async function checkStatus() {
    setChecking(true);
    setNotice('');
    try {
      // Check a pending attempt through server/src/modules/payments/sandbox.routes.js if the browser return was interrupted.
      const result = await apiRequest(`/payments/${payment.id}/check`, { method: 'POST' });
      if (result.status === 'pending') setNotice('Still awaiting verification. Try again after finishing checkout.');
      else setRevision(value => value + 1);
    } catch (err) {
      setNotice(err.message);
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    // The result URL supplies an ID. GET /api/payments/:id/invoice reads the saved status for this customer.
    apiRequest(`/payments/${encodeURIComponent(id)}/invoice`, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        // Consume the matching attempt once so refreshing a paid invoice cannot remove the same cart items twice.
        if (sessionStorage.getItem('listing-gateway-attempt') === data.id && data.status === 'paid') {
          sessionStorage.removeItem('listing-gateway-attempt');
          removePurchased(data.items);
        }
        setPayment(data);
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [id, revision]);

  if (!id || error) return (
    <section className="payment-page">
      <h1>Payment unavailable</h1>
      <p role="alert">{error || 'Check your payment history before trying again.'}</p>
      <Link to="/payments" className="text-link">View payment history</Link>
    </section>
  );
  if (!payment) return <p className="payment-page" role="status">Loading payment…</p>;

  const retry = ['failed', 'cancelled'].includes(payment.status);
  return (
    <section className="payment-page payment-detail">
      <article className="payment-panel">
        <div className="payment-actions">
          <span className="eyebrow">Order #{payment.order_id.slice(0, 8)}</span>
          <PaymentStatus payment={payment} />
        </div>
        <h1>{invoiceId ? 'Invoice' : resultTitle(payment)}</h1>
        <div className="payment-actions payment-info">
          <div>
            <Link className="text-link" to={`/businesses/${payment.business_id}`}>{payment.business_name}</Link>
            <small><PaymentTime at={payment.created_at} label="Ordered" /></small>
            {invoiceId && <small>{orderLabel(payment)}</small>}
          </div>
          <div>
            <strong>{methodLabel(payment)}</strong>
            {payment.paid_at && <small><PaymentTime at={payment.paid_at} test={payment.method !== 'cod'} /></small>}
            {payment.method !== 'cod' && <small>Test only. No money was transferred.</small>}
          </div>
        </div>
        {payment.method === 'sslcommerz' && payment.status === 'pending' &&
          <div className="payment-controls">
            <button className="category-tab" disabled={checking} onClick={checkStatus}>
              {checking ? 'Checking…' : 'Check status'}
            </button>
            {notice && <p role="status">{notice}</p>}
          </div>}
        {payment.status === 'paid' && payment.order_status === 'pending' &&
          <p className="form-error">Stock ran out during checkout. Contact the shop about delivery.</p>}
        {retry && <p>This order was cancelled. Return to your cart to try again.</p>}
        <PaymentSummary payment={payment} />
        <div className="order-address">
          <strong>{payment.fulfillment === 'pickup' ? 'Pickup by' : 'Delivery to'} {payment.customer_name}</strong>
          <small>{payment.delivery_address || payment.business_name} · {payment.delivery_phone}</small>
        </div>
        {invoiceId && <div className="invoice-references">
          <p className="payment-reference">Order {payment.order_id}</p>
          <p className="payment-reference">Transaction {payment.id}</p>
        </div>}
        <div className="payment-actions payment-controls">
          {invoiceId ? <button className="button" onClick={() => window.print()}>Print invoice</button>
            : <Link className="button" to={`/payments/${payment.id}/invoice`}>View invoice</Link>}
          {retry && <Link className="text-link" to="/cart">Return to cart</Link>}
          <Link className="text-link" to="/payments">Order history</Link>
        </div>
      </article>
    </section>
  );
}
