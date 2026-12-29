import { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import { timeLabel } from '../workTime.js';
import '../work.css';

export default function WorkControls({ person, clock, reload }) {
  const [minutes, setMinutes] = useState(person.service_duration_minutes || 20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const left = Math.max(0, Math.ceil((Date.parse(person.status_until) - clock) / 1000));
  const serving = person.status === 'busy';
  const booked = person.status === 'booked';
  const duty = person.duty_kind;

  async function act(action, body) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/service-people/${person.id}/${action}`, {
        method: action.startsWith('booking/') ? 'POST' : 'PATCH', body: JSON.stringify(body),
      });
    } catch (err) { setError(err.message); }
    finally { await reload(); setBusy(false); }
  }
  function updateTimer(seconds) {
    return act('status', seconds > 0 ? { status: 'present', remainingSeconds: seconds } : { status: 'available' });
  }

  return <div className="work-duty">
    {error && <p className="form-error" role="alert">{error}</p>}
    {(booked || serving) && person.customer_name && <strong>Customer · {person.customer_name}</strong>}
    {booked && <div className="work-actions">
      {person.booking_accepted_at
        ? <button className="button button-small" disabled={busy} onClick={() => act('status', { status: 'present', minutes })}>Customer present</button>
        : Date.parse(person.booking_expires_at) > clock && <>
          <button className="button button-small" disabled={busy}
            onClick={() => act('booking/accept', { bookingId: person.booking_id })}>Accept booking</button>
          <button className="category-tab reject-booking" disabled={busy}
            onClick={() => act('booking/reject', { bookingId: person.booking_id })}>Reject booking</button>
        </>}
    </div>}
    {serving ? <>
      <div className="service-timer">
        <button type="button" aria-label="Reduce timer by 2 minutes" disabled={busy} onClick={() => updateTimer(left - 120)}>−</button>
        <strong className="service-timer-display">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</strong>
        <button type="button" aria-label="Add 2 minutes" disabled={busy} onClick={() => updateTimer(left + 120)}>+</button>
        <label className="service-timer-manual">Minutes
          <input type="number" min="1" max="480" value={minutes} onChange={e => setMinutes(e.target.value)} />
        </label>
        <button className="category-tab" disabled={busy || minutes < 1 || minutes > 480} onClick={() => updateTimer(Number(minutes) * 60)}>Set timer</button>
        <button className="category-tab" disabled={busy} onClick={() => updateTimer(0)}>Completed</button>
      </div>
      {duty && <small>Your shift resumes when this service ends.</small>}
    </> : <>
      <strong>{duty ? 'Clocked in since ' + timeLabel(person.duty_started_at) : 'Off the clock'}</strong>
      <div className="work-actions">
        {person.status === 'break' ? <button className="category-tab" disabled={busy}
          onClick={() => act('status', { status: 'available' })}>End break</button>
          : duty !== 'store' && <button className="category-tab" disabled={busy}
            onClick={() => act('duty', { duty: 'store' })}>Clock in at store</button>}
        {duty && <button className="button button-small" disabled={busy || booked} onClick={() => act('duty', { duty: null })}>Clock out</button>}
      </div>
      <small>{booked ? 'Resolve this booking before clocking out.' : 'Clock in to receive bookings. Clock out when you leave or take a break.'}</small>
    </>}
    <div className="work-actions"><Link className="text-link" to="/services/history">View my service history →</Link></div>
  </div>;
}
