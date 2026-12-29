import { useState } from 'react';
import { Link } from 'react-router-dom';
import useServiceAvailability, { acceptanceSeconds, isPendingBooking } from '../useServiceAvailability.js';
import { apiRequest } from '../../../api/http.js';
import { RateService, RatingSummary } from './ServiceRating.jsx';
import { dayLabel, timeLabel } from '../workTime.js';
import StaffInvitation from './StaffInvitation.jsx';
import WorkControls from './WorkControls.jsx';
import AdvanceBookingDialog from './AdvanceBookingDialog.jsx';

const statusText = { available: 'Available', unavailable: 'Unavailable', booked: 'Awaiting response', busy: 'Busy', absent: 'Invitation declined', break: 'On break', pending: 'Invitation pending' };

export default function ServicePeople({ businessId, category, isOwner, canManage = false, ownerEmail, shopName, canBook }) {
  const [error, setError] = useState('');
  const [current, setCurrent] = useState(null);
  const [booking, setBooking] = useState(null);
  const { people, clock, load, loadError } = useServiceAvailability(
    `/businesses/${businessId}/service-people`, 3000, isOwner ? setCurrent : undefined,
  );
  const records = `/businesses/${businessId}/employees`;

  async function act(path, method = 'POST') {
    setError('');
    try {
      await apiRequest(path, { method });
    } catch (e) { setError(e.message); }
    await load();
  }

  return <section id="service-people" className="service-people">
    <h2>Service people</h2>
    <p>Check staff availability and reserve a service.</p>
    {isOwner && <Link className="text-link" to={records}>See employee records →</Link>}
    {(error || loadError) && <p className="form-error" role="alert">{error || loadError}</p>}
    {people.map(person => {
      const pending = isPendingBooking(person);
      const seconds = pending ? acceptanceSeconds(person, clock) : 0;
      const wait = person.blocked_until ? Math.max(0, Math.ceil((Date.parse(person.blocked_until) - clock) / 1000)) : 0;
      const status = pending && !seconds ? 'Checking availability…'
        : person.status === 'booked' && person.booking_accepted_at ? 'Booking accepted'
        : person.status==='available' && person.reserved ? 'Reserved'
        : statusText[person.status] || person.status;
      return <article className={`service-person service-${person.status}`} key={person.id}>
        <div>
          <strong><Link to={`/people/${person.user_id}`}>{person.name}</Link></strong>{person.seat_number && <span> · Seat {person.seat_number}</span>}
          <p>{person.service_name} · <b>{status}</b></p>
          <RatingSummary ratings={person.ratings} />
          {seconds > 0 && <small>{person.is_self ? 'Respond within' : 'Response time left'} {seconds} seconds</small>}
          {wait > 0 && <small>Booking declined. Try again in {Math.floor(wait / 60)}:{String(wait % 60).padStart(2,'0')}.</small>}
          {isOwner && person.email && <small>{person.email}</small>}
        </div>
        {person.history_public && <Link className="text-link" to={`/experience/${person.id}`}>Service history →</Link>}
        {canBook && !isOwner && !person.is_self && <div className="ab-buttons">
          <AdvanceBookingDialog person={person} shopName={shopName} wait={wait} reload={load} />
          <button className="button button-small" disabled={person.status!=='available' || person.reserved || wait > 0 || booking === person.id} onClick={async () => {
            setBooking(person.id);
            try { await act(`/service-people/${person.id}/book`); } finally { setBooking(null); }
          }}>Book service</button>
          {person.reserved && <small>Reserved for an upcoming appointment.</small>}
        </div>}
        {person.is_self && !['pending','absent'].includes(person.status) && <WorkControls person={person} clock={clock} reload={load} />}
        {isOwner && <div className="service-owner-actions">
          {person.status !== 'pending' && <Link className="category-tab" to={records + '?person=' + person.id}>Employee record</Link>}
          <button type="button" className="category-tab" onClick={() => {
            if (window.confirm(`Remove ${person.name} from this seat?`)) act(`/businesses/${businessId}/service-people/${person.id}`, 'DELETE');
          }}>Remove from seat</button>
        </div>}
        {person.unrated && <div className="recent-service">
          <p>{person.unrated.service_name || 'Service'} completed {dayLabel(person.unrated.ended_at)} at {timeLabel(person.unrated.ended_at)}</p>
          <RateService key={person.unrated.id} service={person.unrated} onRated={load} />
        </div>}
      </article>;
    })}
    {canManage && !current && !loadError && <p role="status">Loading availability settings…</p>}
    {canManage && current && <StaffInvitation key={businessId} businessId={businessId} category={category} ownerEmail={ownerEmail}
      current={current} people={people} reload={load} />}
  </section>;
}
