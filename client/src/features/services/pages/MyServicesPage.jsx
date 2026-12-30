import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import useServiceAvailability, { acceptanceSeconds, isPendingBooking } from '../useServiceAvailability.js';
import { RateService } from '../components/ServiceRating.jsx';
import { dayLabel, timeLabel } from '../workTime.js';
import WorkControls from '../components/WorkControls.jsx';
import AdvanceBookings from '../components/AdvanceBookings.jsx';

function ReceivedServices() {
  // GET /api/service-people/received → receivedServices in server/src/modules/service-people/service-ratings.js.
  const { people: services, load, loadError } = useServiceAvailability('/service-people/received', 30000);
  // This is the initial number of received services displayed. Show more reveals additional rows already loaded.
  const [limit, setLimit] = useState(5);
  return <section className="work-panel received-services">
    <header>
      <h2>Services received</h2>
      <button type="button" className="category-tab" onClick={load}>Refresh</button>
    </header>
    {loadError && <p role="alert" className="form-error">{loadError}</p>}
    {!loadError && !services.length && <p>After a booking is completed, you can rate the service here.</p>}
    {services.slice(0,limit).map(service => <article className="received-service" key={service.id}>
      <div>
        <strong>{service.service_name || 'Service'} · {service.business}</strong>
        <div><Link className="text-link" to={`/people/${service.worker_id}`}>{service.worker}</Link></div>
        <small>{dayLabel(service.ended_at)} at {timeLabel(service.ended_at)} (Dhaka)</small>
      </div>
      <RateService service={service} onRated={load} />
    </article>)}
    {services.length > limit && <button className="category-tab" onClick={() => setLimit(limit+10)}>Show more</button>}
  </section>;
}

export default function MyServicesPage() {
  const { people: assignments, clock, load, loadError } = useServiceAvailability('/service-people/mine', 5000);
  const [error, setError] = useState('');
  async function accept(id) {
    setError('');
    try {
      await apiRequest(`/service-people/${id}/accept`, { method: 'POST' });
    } catch (e) { setError(e.message); }
    await load();
  }
  return (
    <section className="work-page">
      <p className="eyebrow">Service workspace</p>
      <h1>My Services</h1>
      <div className="work-actions">
        <Link className="button button-small" to="/services/history">My service history</Link>
        <Link className="text-link" to="/listings">Profile</Link>
      </div>
      <AdvanceBookings refreshWork={load} />
      <h2>My assignments</h2>
      {(error || loadError) && <p className="form-error" role="alert">{error || loadError}</p>}
      {assignments.length === 0 ? <p>No service assignments yet.</p> : (
        <div className="directory-grid">
          {assignments.map(item => {
            const pending = isPendingBooking(item);
            const seconds = pending ? acceptanceSeconds(item, clock) : 0;
            const status = pending ? (seconds ? 'Awaiting acceptance' : 'Checking availability…')
              : item.status === 'booked' ? 'Booking accepted'
              : item.status === 'pending' ? 'Invitation pending' : !item.accepted_at ? 'Invitation declined'
              : item.status === 'available' ? 'Available' : item.status === 'unavailable' ? 'Unavailable'
              : item.status === 'busy' ? 'Busy' : 'On break';
            return (
              <article className="work-panel" key={item.id}>
                <h2>{item.business_name}</h2>
                <p>{item.service_name}{item.seat_number ? ` · Seat ${item.seat_number}` : ''}</p>
                <p><strong>{status}</strong>
                  {seconds > 0 && <strong className="booking-count-badge">1</strong>}
                </p>
                {seconds > 0 && <small>Accept within {seconds} seconds</small>}
                {item.status === 'pending' && <button className="button button-small" onClick={() => accept(item.id)}>Accept invitation</button>}
                {item.accepted_at && <WorkControls person={item} clock={clock} reload={load} />}
                <p><Link className="text-link" to={`/businesses/${item.business_id}#service-people`}>View shop</Link></p>
              </article>
            );
          })}
        </div>
      )}
      <ReceivedServices />
    </section>
  );
}
