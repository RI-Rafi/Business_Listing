
import timeAgo from '../../../utils/timeAgo.js';
import { Link } from 'react-router-dom';
import PaymentTime from '../../payments/PaymentTime.jsx';

export default function NotificationItem({ notification, act, onClose }) {
  const path = `/notifications/${notification.id}`;
  const { businessName, paidAt, testPayment } = notification.data || {};

  const request = ['item_request', 'feature_request', 'service_person_invitation'].includes(notification.type);
  const actions = notification.data?.actions;
  const canAccept = !notification.response &&
    (Array.isArray(actions) ? actions.includes('accept') : request);

  const paymentNotice = ['payment', 'shop_order', 'salary_payment'].includes(notification.type);

  return (
    <article className={`notification-item ${notification.read_at ? '' : 'notification-unread'}`}>
      <div className="notification-copy">
        <div className="notification-title">
          <strong>{notification.title}</strong>
          <time dateTime={notification.created_at}>{timeAgo(notification.created_at)}</time>
        </div>

        {businessName && <span className="notification-business">{businessName}</span>}

        <div className="notification-rich rich-text" dangerouslySetInnerHTML={{ __html: notification.message }} />

        {notification.data?.startsAt && notification.type !== 'advance_booking' &&
          <small>Starts {new Date(notification.data.startsAt).toLocaleString()}</small>}

        {paymentNotice && <small>
          {paidAt
            ? <PaymentTime at={paidAt} test={testPayment} />
            : <PaymentTime at={notification.created_at} label="Notified" />}
        </small>}

        {notification.response && <small>Responded · {notification.response}</small>}
      </div>

      <div className="notification-footer">
        <div className="notification-links">
          {notification.type === 'advance_booking' &&
            <Link onClick={onClose} to="/services#appointments">View advance bookings</Link>}

          {notification.type === 'shop_order' && (
            <Link onClick={onClose} to={notification.data?.businessId
              ? `/payments?view=business&businessId=${notification.data.businessId}`
              : '/payments?view=business'}>Business orders</Link>
          )}

          {notification.type === 'salary_payment' && (
            <Link onClick={onClose} to={`/services/history?month=${notification.data.month}#salary-${notification.data.businessId}`}>View salary receipt</Link>
          )}

          {notification.type === 'payment' && notification.data?.paymentId && (
            <Link onClick={onClose} to={`/payments/${notification.data.paymentId}/invoice`}>View invoice</Link>
          )}

          {notification.type === 'business_verification' && notification.data?.businessId && (
            <Link onClick={onClose} to={notification.data.action === 'verify'
              ? `/businesses/${notification.data.businessId}` : `/verification/${notification.data.businessId}`}>
              {notification.data.action === 'verify' ? 'View shop' : 'Verify business'}
            </Link>
          )}

          {!notification.response && request &&
            <Link to={`/requests/${notification.id}`} onClick={onClose}>Review request</Link>}

          {notification.type === 'service_booking' && notification.data?.businessId && (
            <Link onClick={onClose} to={`/services?businessId=${notification.data.businessId}`}>Open service page</Link>
          )}

          {notification.type === 'service_booking_rejected' && notification.data?.businessId &&
            <Link onClick={onClose} to={`/businesses/${notification.data.businessId}#service-people`}>View available staff</Link>}

          {notification.type === 'reminder' && notification.data?.businessId && (
            <Link onClick={onClose} to={`/businesses/${notification.data.businessId}`}>Open shop</Link>
          )}

          {notification.type === 'reminder' && (
            <Link onClick={onClose} to="/reminders">Manage reminders</Link>
          )}

          {canAccept && (
            <button className="notification-accept" onClick={() => act(`${path}/respond`, {
              method: 'POST',
              body: JSON.stringify({ decision: 'accept' }),
            })}>Accept</button>
          )}
        </div>

        <div className="notification-tools">
          {!notification.read_at && (
            <button type="button" aria-label="Mark read" title="Mark read"
              onClick={() => act(`${path}/read`)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 5 5L20 6" /></svg>
            </button>
          )}

          <button type="button" className="notification-trash" aria-label="Move to trash" title="Move to trash"
            onClick={() => act(`${path}/trash`)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6h18M9 6V3h6v3M5.5 6l1 14a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" />
            </svg>
          </button>
        </div>
      </div>
    </article>
  );
}
