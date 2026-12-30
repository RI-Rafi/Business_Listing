import './payments.css';

export function money(amount) {
  return '৳' + Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function methodLabel(payment) {
  if (payment.method === 'sslcommerz') return 'SSLCommerz · Sandbox';
  if (payment.custom_demo && payment.demo_channel === 'Cash salary') return 'Cash · Test';
  if (payment.method === 'cash') return 'Cash';
  if (payment.method === 'demo') return payment.demo_channel + ' · Demo';
  return payment.fulfillment === 'pickup' ? 'Cash on pickup' : 'Cash on delivery';
}

// Order status tracks fulfillment. A confirmed cash order can still have a pending payment.
export function orderLabel(payment) {
  if (payment.order_status === 'delivered') return payment.fulfillment === 'pickup' ? 'Picked up' : 'Delivered';
  if (payment.order_status === 'pending') return payment.status === 'paid' ? 'Stock review' : 'Awaiting payment';
  return payment.order_status === 'cancelled' ? 'Cancelled' : 'Confirmed';
}

export function PaidBadge({ sandbox = false }) {
  return <span className="payment-status is-paid" title={sandbox ? 'Paid in the SSLCommerz sandbox. No money moved.' : undefined}>
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 8.5 6.4 12 13 4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    Paid
  </span>;
}

export function PaymentStatus({ payment }) {
  // The badge describes this transaction. A successful sandbox receipt never settles cash wages.
  const sandbox = payment.method === 'sslcommerz';
  if (payment.status === 'paid' || ((sandbox || payment.custom_demo) && payment.status === 'simulated')) {
    return <PaidBadge sandbox={sandbox} />;
  }
  const due = payment.method === 'cod' && payment.status === 'pending';
  return <span className={`payment-status is-${payment.status}`}>
    {due ? 'Cash due' : payment.status}
  </span>;
}

// ***Display amounts already calculated in server/src/modules/payments/constants.js. Change fees there for both quote and checkout.
export default function PaymentSummary({ payment }) {
  const rate = payment.rate?.toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 2 });
  return (
    <div className="payment-summary">
      <div className="summary-items">
        {payment.items.map(item => (
          <div className="payment-line" key={item.product_id}>
            <strong>{item.product_name}</strong>
            <span>{item.quantity} × {money(item.unit_price)}</span>
          </div>
        ))}
      </div>
      <div className="payment-line"><span>Subtotal</span><span>{money(payment.subtotal)}</span></div>
      <div className="payment-line">
        <span>Service charge{rate && ` (${rate})`}</span>
        <span>{money(payment.service_charge)}</span>
      </div>
      <div className="payment-line">
        <span>{payment.fulfillment === 'pickup' ? 'Shop pickup' : 'Delivery fee'}</span>
        <span>{money(payment.delivery_fee)}</span>
      </div>
      <div className="payment-line payment-total"><strong>Total (BDT)</strong><strong>{money(payment.total)}</strong></div>
    </div>
  );
}
