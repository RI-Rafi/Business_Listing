import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import useServiceAvailability from '../useServiceAvailability.js';
import { CalendarIcon } from './AdvanceBookingDialog.jsx';

const when = new Intl.DateTimeFormat('en-US', {
  weekday:'short', month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZone:'Asia/Dhaka',
});

export default function AdvanceBookings({ reminders=false, refreshWork }) {
  const { people:rows, load, clock, loadError } = useServiceAvailability('/advance-bookings/mine',15000);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const {hash} = useLocation();
  const pending = rows.filter(row=>row.status==='pending');
  const upcoming = rows.filter(row=>row.status!=='pending');
  const count = pending.filter(row=>row.isProvider).length;

  useEffect(()=>{
    if (hash==='#appointments') document.getElementById('appointments')?.scrollIntoView();
  },[hash]);
  useEffect(()=>{
    window.addEventListener('appointments-changed',load);
    return ()=>window.removeEventListener('appointments-changed',load);
  },[load]);

  async function decide(row,action) {
    if (busy || (action==='cancel' && !window.confirm('Cancel this appointment and notify both people?'))) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest('/advance-bookings/'+row.id+'/'+action,{method:'PATCH'});
      setNotice(({accept:'Appointment confirmed. Both reminders are set.',reject:'Booking declined. Customer notified.',
        cancel:'Appointment cancelled.',start:'Service started. Manage the timer under My assignments.'})[action]);
    } catch(err) { setError(err.message); }
    finally {
      await Promise.all([load(),refreshWork?.()]);
      setBusy(false);
    }
  }

  function appointment(row) {
    const start = Date.parse(row.starts_at);
    const waiting = row.status==='pending';
    const active = row.status==='in_progress';
    const due = !waiting && !active && start<=clock && clock<Date.parse(row.arrive_by);
    const minutes = Math.round((Date.parse(row.ends_at)-start)/60000);
    return <article key={row.id} className="ab-card">
      <div className="ab-summary">
        <span className={'ab-tag'+(waiting?' ab-wait':'')}>{waiting?'Pending':active?'In progress':due?'Due now':'Confirmed'}</span>
        <strong>{when.format(start)} · {minutes} min</strong>
        <p>{row.isProvider ? row.customer+(waiting?' requested ':' booked ')+row.service_name+' with you' :
          (waiting?'You requested ':'You booked ')+row.service_name+' with '+row.provider} at <Link to={'/businesses/'+row.business_id+'#service-people'}>{row.business}</Link></p>
        <small>{waiting ? (row.isProvider?'Respond by ':'Request expires ')+when.format(new Date(row.expires_at)) :
          active?'Service timer running':due?(row.isProvider?'Start by ':'Arrive by ')+when.format(new Date(row.arrive_by)):
          'Alerts 15 minutes before and at the start'} · Dhaka time</small>
      </div>
      <div className="ab-controls">
        {waiting && row.isProvider ? <>
          <button className="button button-small" disabled={busy} onClick={()=>decide(row,'accept')}>Accept</button>
          <button className="category-tab" disabled={busy} onClick={()=>decide(row,'reject')}>Reject</button>
        </> : <>
          {due && row.isProvider && !reminders && <button className="button button-small" disabled={busy}
            onClick={()=>decide(row,'start')}>Customer present</button>}
          {row.isProvider && reminders && <Link className="text-link" to="/services#appointments">My Services →</Link>}
          {!active && <button className="category-tab" disabled={busy} onClick={()=>decide(row,'cancel')}>
            {waiting?'Withdraw request':'Cancel booking'}</button>}
        </>}
      </div>
    </article>;
  }
  if (reminders && !upcoming.length && !notice && !error && !loadError) return null;
  return <section id="appointments" className="ab-list">
    <h2><CalendarIcon />{reminders?'Service appointments':'Advance bookings'}
      {!reminders && count>0 && <span className="booking-count-badge">{count}</span>}
    </h2>
    {(error || loadError) && <p className="form-error" role="alert">{error || loadError}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}
    {!reminders && !rows.length && !loadError && <p>Requests you send or receive will appear here.</p>}
    {!reminders && pending.length>0 && <><h3>Pending requests</h3>{pending.map(appointment)}</>}
    {!reminders && upcoming.length>0 && <h3>Upcoming appointments</h3>}
    {upcoming.map(appointment)}
  </section>;
}
