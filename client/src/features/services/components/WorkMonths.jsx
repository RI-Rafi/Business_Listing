import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import SalaryPayments from './SalaryPayments.jsx';
import { dayLabel, elapsed, monthLabel, timeLabel } from '../workTime.js';
import '../work.css';

export const taka = amount => '৳' + Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tasks = { store: 'At the store', selling: 'Selling products' };

export default function WorkMonths({ person, owner = false, onSaved }) {
  const location = useLocation();
  const [selected, setSelected] = useState('');
  const anchor = owner ? 'salary' : 'salary-' + person.business_id;
  useEffect(() => {
    if (location.hash !== '#' + anchor) return;
    setSelected(new URLSearchParams(location.search).get('month'));
    const frame = requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [location, anchor]);
  const month = person.months.find(m => m.key === selected) || person.months[0];
  const index = person.months.indexOf(month);
  return <div className="work-log">
    {!owner && <div className="work-months" role="group" aria-label="Choose month">
      {person.months.map((item, index) =>
        <button key={item.key} type="button" aria-pressed={month === item} onClick={() => setSelected(item.key)}>
          <small>{index ? index === 1 ? 'Previous month' : 'Earlier' : 'This month'}</small>
          <strong>{monthLabel(item.key)}</strong>
          <span>{item.days.length} {item.days.length === 1 ? 'day' : 'days'} · {elapsed(item.seconds)}</span>
        </button>
      )}
    </div>}
    <div id={anchor} className="salary-anchor">
      {owner && <div className="salary-period">
        <h3>Salary</h3>
        <div>
          <button aria-label="Earlier month" disabled={!person.months[index + 1]}
            onClick={() => setSelected(person.months[index + 1].key)}>‹</button>
          <select aria-label="Salary month" value={month.key} onChange={e => setSelected(e.target.value)}>
            {person.months.map(m => <option key={m.key} value={m.key}>{monthLabel(m.key)}</option>)}
          </select>
          <button aria-label="Later month" disabled={!index}
            onClick={() => setSelected(person.months[index - 1].key)}>›</button>
        </div>
      </div>}
      <SalaryPayments key={month.key} month={month} period={monthLabel(month.key)}
        person={person} onSaved={onSaved} />
    </div>
    <h3>{monthLabel(month.key)} · Daily record</h3>
    {!month.days.length && <p>No work recorded this month.</p>}
    {month.days.map(day => <details className="work-day" key={day.date}>
      <summary><span>{dayLabel(day.date)}</span> · {elapsed(day.seconds)}
        {owner && <strong>{taka(day.pay / 100)}</strong>}
      </summary>
      {day.entries.map((entry, i) => <div className="work-entry" key={i}>
        <div>
          <strong>{tasks[entry.kind] || entry.role || person.role}</strong>
          {entry.active && <span className="work-badge">In progress</span>}
          {entry.customer && <div>{entry.customer}</div>}
          {entry.acceptedAt && <small>Booking accepted {dayLabel(entry.acceptedAt)} · {timeLabel(entry.acceptedAt)}</small>}
          <small>{timeLabel(entry.start)} – {entry.active ? 'ongoing' : timeLabel(entry.end)}</small>
        </div>
        <div><strong>{elapsed(entry.seconds)}</strong>
          {owner && <small>{taka(entry.rate)} / hour</small>}
        </div>
      </div>)}
    </details>)}
    <small>Times in Dhaka · {owner ? 'Daily pay uses the rate recorded for each work period.' : 'Only you and the shop owner can view these times.'}</small>
  </div>;
}
