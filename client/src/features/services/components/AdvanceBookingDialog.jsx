import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../../../api/http.js';
import '../advance-bookings.css';

export function CalendarIcon({ checked = false }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="4" />
    <path d="M7.5 3v4M16.5 3v4M3 10h18" />
    {checked ? <path className="ab-tick" d="m8.5 15.5 2.5 2.3 4.8-5" /> :
      <path d="M8 14h.2m3.8 0h.2m3.8 0h.2M8 17.5h.2m3.8 0h.2" />}
  </svg>;
}

const zone = 'Asia/Dhaka';
const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: zone });
const dayName = new Intl.DateTimeFormat('en-GB', { weekday:'short', timeZone: zone });
const shortDate = new Intl.DateTimeFormat('en-GB', { day:'numeric', month:'short', timeZone: zone });
const clock = new Intl.DateTimeFormat('en-US', { hour:'numeric', minute:'2-digit', timeZone: zone });
const dayMs = 86400000;
const at = (day, time) => Date.parse(day+'T'+time+':00+06:00');

function RequestDialog({ person, shopName, origin, finish }) {
  const modal = useRef(null);
  const [calendar,setCalendar] = useState(null);
  const [day,setDay] = useState('');
  const [time,setTime] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [closing,setClosing] = useState(null);
  const [refresh,setRefresh] = useState(0);
  const [settled,setSettled] = useState(false);
  const now = Date.parse(calendar?.now) || Date.now();
  const days = [0,1,2].map(i => dateKey.format(now+i*dayMs));
  const minTime = now + 30*60000;
  const duration = calendar?.duration ?? person.service_duration_minutes;
  const start = time && day ? at(day,time) : null;
  const end = start + duration*60000;
  const reserved = (calendar?.reserved ?? []).filter(slot =>
    Date.parse(slot.start) < at(day,'00:00')+dayMs && Date.parse(slot.end) > at(day,'00:00'));
  const overlap = calendar?.busy_until && Date.parse(calendar.busy_until)>start ||
    (calendar?.reserved ?? []).some(slot => Date.parse(slot.start)<end && Date.parse(slot.end)>start);
  const warning = !start ? '' : start<minTime ? 'Choose a time at least 30 minutes from now.'
    : overlap ? 'This time overlaps another service. Choose a different time.' : '';

  useLayoutEffect(() => {
    const dialog = modal.current;
    dialog.showModal();
    // Measure the actual button and the centered modal so the motion works
    // even on a scrolled shop page or a narrow phone.
    function measure() {
      const r = origin.current.getBoundingClientRect();
      const style = dialog.style;
      style.setProperty('--ab-x', r.left+r.width/2-window.innerWidth/2+'px');
      style.setProperty('--ab-y', r.top+r.height/2-window.innerHeight/2+'px');
      style.setProperty('--ab-w', r.width/dialog.offsetWidth);
      style.setProperty('--ab-h', r.height/dialog.offsetHeight);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(dialog);
    window.addEventListener('resize',measure);
    measure();
    return () => {
      window.removeEventListener('resize',measure);
      observer.disconnect();
      dialog.close();
    };
  }, [origin]);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/advance-bookings/availability/'+person.id,{signal:controller.signal})
      .then(result => {
        if (controller.signal.aborted) return;
        const today = dateKey.format(new Date(result.now));
        const first = at(today,'23:59') < Date.parse(result.now)+1800000 ? dateKey.format(Date.parse(result.now)+dayMs) : today;
        setDay(current => current && current>=first ? current : first);
        setCalendar(result);
      }).catch(err=>{ if(!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [person.id,refresh]);

  async function submit(event) {
    event.preventDefault();
    if (busy || !calendar || !start || warning || closing!==null) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest('/advance-bookings',{method:'POST',
        body:JSON.stringify({personId:person.id,startsAt:new Date(start).toISOString()})});
      setClosing(true);
    } catch(err) {
      setError(err.message);
      setBusy(false);
      setRefresh(value=>value+1);
    }
  }
  function cancel() { if (!busy && closing===null) setClosing(false); }
  return createPortal(<dialog ref={modal} className={'ab-dialog '+(closing!==null?'ab-leave':settled?'':'ab-enter')}
    aria-label="Book in advance" onCancel={event=>{event.preventDefault(); cancel();}}
    onClick={event=>{if(event.target===modal.current)cancel();}}
    onAnimationEnd={event=>{
      if (event.target!==modal.current || event.pseudoElement) return;
      if (event.animationName==='ab-fold') finish(closing);
      if (event.animationName==='ab-expand') setSettled(true);
    }}>
    <form onSubmit={submit}>
      <header><span className="ab-symbol"><CalendarIcon /></span>
        <div><h2>Book in advance</h2><p>{shopName}</p></div>
        <button className="ab-close" type="button" aria-label="Close" onClick={cancel} disabled={busy}>×</button>
      </header>
      <div className="ab-person"><strong>{person.name}</strong><span>{person.service_name} · {duration} min</span></div>
      <fieldset disabled={busy || !calendar}>
        <legend>Choose a day</legend>
        <div className="ab-days">{days.map((key,i)=>{
          const date = at(key,'12:00');
          return <button type="button" key={key} aria-pressed={day===key} disabled={at(key,'23:59')<minTime}
            onClick={()=>{setDay(key); setError('');}}>
            <span>{['Today','Tomorrow',dayName.format(date)][i]}</span>
            <strong>{shortDate.format(date)}</strong>
          </button>;
        })}</div>
        <label className="ab-label">Preferred time <span>Dhaka time</span>
          <input type="time" required value={time} onChange={e=>{setTime(e.target.value);setError('');}} />
        </label>
        {start && !warning && <p className="ab-end">Expected finish · <strong>{clock.format(end)}{dateKey.format(end)!==day?' next day':''}</strong></p>}
        {!!reserved.length && <div className="ab-reserved">Reserved times
          <div>{reserved.map(slot=><span key={slot.start}>{clock.format(new Date(slot.start))} – {clock.format(new Date(slot.end))}</span>)}</div>
        </div>}
      </fieldset>
      {!calendar && !error && <p role="status">Checking availability…</p>}
      {calendar && <p className="ab-help">Allow at least 30 minutes’ notice. Your appointment is confirmed when {person.name} accepts.</p>}
      {(error || warning) && <p className="form-error" role="alert">{error || warning}</p>}
      <footer>
        <button type="button" className="category-tab" disabled={busy} onClick={cancel}>Cancel</button>
        <button className="button button-small" disabled={busy || !start || !!warning || !calendar}>
          {closing===true?'Request sent':busy?'Sending…':'Request booking'}
        </button>
      </footer>
    </form>
  </dialog>, document.body);
}

export default function AdvanceBookingDialog({ person, shopName, wait, reload }) {
  const button = useRef(null);
  const navigate = useNavigate();
  const [open,setOpen] = useState(false);
  const [sent,setSent] = useState(false);
  const pending = sent || person.advance_pending;
  function finish(success) {
    setOpen(false);
    if (success) {
      setSent(true);
      reload().finally(()=>setSent(false));
    }
    requestAnimationFrame(()=>button.current?.focus({preventScroll:true}));
  }
  return <>
    <button type="button" ref={button} className={'ab-trigger'+(open?' ab-launch':'')+(pending?' ab-sent':'')}
      aria-haspopup={pending?undefined:'dialog'} disabled={wait>0 && !pending}
      onClick={()=>pending ? navigate('/services#appointments') : setOpen(true)}>
      <span className="ab-glyph"><CalendarIcon checked={pending && !open} /></span>
      <span aria-live="polite">{pending && !open?'Request sent':'Book in advance'}</span>
    </button>
    {open && <RequestDialog person={person} shopName={shopName} origin={button} finish={finish} />}
  </>;
}
