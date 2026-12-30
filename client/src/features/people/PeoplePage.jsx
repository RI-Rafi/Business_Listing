import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import { dayLabel } from '../services/workTime.js';
import MemberSearchField, { businessLocation } from './MemberSearchField.jsx';
import { RatingSummary } from '../services/components/ServiceRating.jsx';
import '../services/work.css';
import './people.css';

const profileBase = window.location.origin + '/people/';

const empty = { mode: 'person', term: '', from: '', to: '' };

function WorkDates({ from, to, onChange }) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka' }).format(new Date());
  // The date filter includes today, so subtract six days for a seven-day window. Keep the button label in sync.
  const weekStart = new Date(today);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const ranges = [
    ['All dates', '', ''],
    ['Today', today, today],
    ['Last 7 days', weekStart.toISOString().slice(0, 10), today],
    ['This month', today.slice(0, 8) + '01', today],
  ];
  return <fieldset className="people-dates">
    <legend>Work dates <span>· Dhaka time</span></legend>
    <div className="people-presets">
      {ranges.map(([label, start, end]) => <button key={label} type="button"
        aria-pressed={from === start && to === end} onClick={() => onChange(start, end)}>{label}</button>)}
    </div>
    <div className="people-range">
      <label>From<input type="date" value={from} onChange={e => onChange(e.target.value, to)} /></label>
      <label>To<input type="date" value={to} onChange={e => onChange(from, e.target.value)} /></label>
    </div>
  </fieldset>;
}

function MemberResult({ person, user, search }) {
  const title = <div><strong>{person.name}</strong>{person.id === user.id && ' (you)'}</div>;
  const profile = '/people/' + person.id;
  if (!person.experience) return <Link className="work-panel people-result" to={profile}>
    <div>{title}<small>{person.id}</small></div>
    <RatingSummary ratings={person.ratings} />
  </Link>;

  return <article className="work-panel people-match">
    <header>
      <Link to={profile} state={{ businessSearch: search }} className="people-member">
        <span aria-hidden="true">{person.name.slice(0, 1).toUpperCase()}</span>
        <div>{title}<small>View profile →</small></div>
      </Link>
      <RatingSummary ratings={person.ratings} />
    </header>
    {person.experience.map(item => {
      const location = [item.area, item.city].filter(Boolean).join(', ');
      return <Link key={item.id} className="people-work" to={`/experience/${item.id}`}>
        <div>
          <strong>{item.business}</strong>{location && <span> · {location}</span>}
          <div>{item.role}{item.services > 0 && ` · ${item.services} ${item.services === 1 ? 'service' : 'services'}`}</div>
          <small>{search.from || search.to ? 'Latest work in range' : 'Last worked'} · {dayLabel(item.lastWorked)}</small>
        </div>
        <span className="text-link">View experience →</span>
      </Link>;
    })}
  </article>;
}

// POST /api/users/search → server/src/modules/users/users.routes.js → byPerson or byBusiness.
// See database/migrations/001_initial_schema.sql for users and 026_public_work_history.sql for the public histories view.
function searchMembers({ filters, offset = 0 }, lookup, signal) {
  const { mode, from, to, shop } = filters;
  return apiRequest('/users/search', {
    method: 'POST', signal,
    body: JSON.stringify({
      mode, term: lookup, offset, from: from || undefined, to: to || undefined,
      businessId: shop?.id, suggestBusinesses: mode === 'business' && !shop && !offset,
    }),
  });
}

function Directory({ user }) {
  const navigate = useNavigate();
  const saved = useLocation().state?.businessSearch;
  const [request, setRequest] = useState({ filters: saved || empty });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const { filters } = request;
  const { mode, term, from, to, shop } = filters;
  const business = mode === 'business';
  const reversed = Boolean(from && to && from > to);
  const value = term.trim();
  // A profile link copied from this site becomes a user ID before searching. Dates apply only in business mode.
  const lookup = !business && value.startsWith(profileBase) ? value.slice(profileBase.length) : value;
  // Keep the minimum length in sync with MemberSearchField.jsx, the hint below and the server's search schema.
  const ready = lookup.length >= 2 && !reversed;
  // Preview five people from the current results. The separate business suggestion limit lives in businessSuggestions on the server.
  const matches = business ? result?.businesses : result?.data.slice(0, 5);
  const previewingPeople = !business && open && matches?.length > 0;

  useEffect(() => {
    if (!ready) return;
    const { filters, offset, typing } = request;
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      setBusy(true);
      try {
        const page = await searchMembers(request, lookup, signal);
        if (signal.aborted) return;
        setResult(current => offset ? { ...current, more: page.more, data: current.data.concat(page.data) } : page);
        // Only retain business filters when returning from a result. Personal
        // searches may contain private email addresses.
        if (filters.mode === 'business' && !offset && request.save) {
          navigate('/people', { replace: true, state: { businessSearch: filters } });
        }
      } catch (err) {
        if (!signal.aborted) setError(err.message);
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }

    // Submit, date changes and pagination run immediately. Cancel both pending
    // timers and in-flight requests as soon as the user edits a search.
    // Debounce typing by 220 ms so a burst of keystrokes usually sends one request.
    const timer = typing ? setTimeout(load, 220) : undefined;
    if (!typing) load();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [request, navigate, ready, lookup]);

  function search(next, options = {}) {
    setOpen(Boolean(options.typing));
    setError('');
    setBusy(false);
    if (!options.offset) setResult(null);
    if (saved && (next.mode !== 'business' || next.term.trim().length < 2)) {
      navigate('/people', { replace: true, state: null });
    }
    setRequest({ filters: next, save: true, ...options });
  }

  // A person opens a profile. A business ID narrows the query to the selected branch, even when two names match.
  function select(item) {
    if (business) search({ ...filters, term: item.name, shop: item });
    else navigate('/people/' + item.id);
  }

  return <section className="work-page people-page">
    <p className="eyebrow">Local Listing</p>
    <h1>Find people</h1>
    <form className="work-panel people-search" onSubmit={event => { event.preventDefault(); search(filters); }}>
      <div className="people-modes" role="group" aria-label="Search by">
        {['person','business'].map(option => <button key={option} type="button" aria-pressed={mode === option}
          onClick={() => { if (mode !== option) search({ ...empty, mode: option }); }}>
          {option === 'person' ? 'By person' : 'By business'}
        </button>)}
      </div>
      <MemberSearchField key={mode} business={business} term={term} matches={matches || []}
        open={open} setOpen={setOpen}
        onChange={term => search({ ...filters, term, shop: undefined }, { typing: true })}
        onSelect={select} disabled={busy || !ready} />
      {shop && <div className="people-selected">
        <small>{businessLocation(shop)}</small>
        <button type="button" className="text-link" onClick={() => search({ ...filters, shop: undefined })}>All name matches</button>
      </div>}
      {value.length === 1 && <small role="status">Type one more character to see matches.</small>}
      {business && <WorkDates from={from} to={to} onChange={(from, to) => search({ ...filters, from, to })} />}
      {reversed && <p role="alert" className="form-error">Select an end date on or after the start date.</p>}
      <small>{business ? 'Only completed work from public histories appears here.'
        : 'Only active Local Listing accounts appear here. Email addresses stay private.'}</small>
    </form>
    {error && <p role="alert" className="form-error">{error}</p>}
    {busy && <p role="status">Searching…</p>}
    {result && !result.data.length && <p role="status">{business
      ? 'No public work found. Try a different business name or date range.'
      : 'No members found. Try another name or check the email or ID.'}</p>}
    {previewingPeople && result.data.length > matches.length && <button type="button" className="category-tab" onClick={() => setOpen(false)}>View all matches</button>}
    {!previewingPeople && result?.data.length > 0 && <h2 role="status">{result.data.length}{result.more && '+'} {result.data.length === 1 ? 'person' : 'people'} found</h2>}
    {!previewingPeople && result?.data.map(person => <MemberResult key={person.id} person={person} user={user} search={filters} />)}
    {!previewingPeople && result?.more && <button className="category-tab" disabled={busy} onClick={() => search(filters, { offset: result.data.length })}>Show more</button>}
    <div className="work-actions"><Link className="text-link" to={`/people/${user.id}`}>My public profile and ID →</Link></div>
  </section>;
}

function PublicProfile({ id, user }) {
  const { state } = useLocation();
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    // GET /api/users/:id is public. The server returns overall ratings plus the histories this member chose to publish.
    apiRequest('/users/' + id, { signal: controller.signal })
      .then(setProfile)
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [id]);

  async function copyProfile() {
    const url = profileBase + id;
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Profile link copied.');
    } catch { setNotice('Copy this profile link manually — ' + url); }
  }

  if (error) return <p className="work-page form-error" role="alert">{error}</p>;
  if (!profile) return <p className="work-page" role="status">Loading member profile…</p>;
  const { name, ratings, experience } = profile;
  return <section className="work-page people-page">
    {user && <div className="work-actions profile-actions">
      <Link className="button button-small find-people" to="/people" state={state}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
        </svg>
        Find people
      </Link>
      {user.id === id && <Link className="button button-small" to="/services/history">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="3" />
          <circle cx="8" cy="10" r="2" /><path d="M5 16c0-4 6-4 6 0M14 10h5m-5 4h3" />
        </svg>
        Manage my experience cards
      </Link>}
    </div>}
    <article className="work-panel">
      <p className="eyebrow">Local Listing member</p>
      <h1>{name}</h1>
      <small>Local Listing ID · <span className="member-id">{id}</span></small>
      <div className="work-actions">
        <button className="button button-small" onClick={copyProfile}>Copy profile link</button>
      </div>
      {notice && <small role="status">{notice}</small>}
      <div className="people-rating">
        <div><h2>Customer ratings</h2><RatingSummary ratings={ratings} /><small>Across all completed services</small></div>
        {ratings.count > 0 && <div>
          {ratings.stars.map((n, i) => <div className="people-stars" key={i}>
            <span>{5-i} ★</span><progress aria-label={5-i + ' stars'} value={n} max={ratings.count} /><span>{n}</span>
          </div>)}
        </div>}
      </div>
    </article>
    <h2>Public service history</h2>
    {!experience.length && <p>No service histories have been shared.</p>}
    {experience.map(item => <Link className="work-panel people-result" key={item.id} to={`/experience/${item.id}`}>
      <div><strong>{item.role}</strong><small>{item.business}</small></div>
      <span className="text-link">View experience →</span>
    </Link>)}
  </section>;
}

export default function PeoplePage({ user }) {
  const { id } = useParams();
  return id ? <PublicProfile id={id} user={user} /> : <Directory user={user} />;
}
