import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import { RatingSummary } from '../services/components/ServiceRating.jsx';
import '../services/work.css';
import './people.css';

const profileBase = window.location.origin + '/people/';

function Directory({ user }) {
  const [term, setTerm] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function search(offset = 0) {
    setBusy(true);
    setError('');
    try {
      const value = term.trim();
      const lookup = value.startsWith(profileBase) ? value.slice(profileBase.length) : value;
      const page = await apiRequest('/users/search', {
        method: 'POST', body: JSON.stringify({ term: lookup, offset }),
      });
      setResult({ ...page, data: offset ? result.data.concat(page.data) : page.data });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return <section className="work-page people-page">
    <p className="eyebrow">Local Listing</p>
    <h1>Find people</h1>
    <form className="work-panel people-search" onSubmit={event => { event.preventDefault(); search(); }}>
      <label htmlFor="people-query">Search members by name, full email, ID or profile link</label>
      <input id="people-query" type="search" required minLength={2} maxLength={254} value={term}
        placeholder="Name, email, ID or profile link" disabled={busy} onChange={event => {
          setTerm(event.target.value);
          setResult(null);
          setError('');
        }} />
      <button className="button" disabled={busy || term.trim().length < 2}>Search</button>
      <small>Only active Local Listing accounts appear here. Email addresses stay private.</small>
    </form>
    {error && <p role="alert" className="form-error">{error}</p>}
    {busy && <p role="status">Searching…</p>}
    {result && !result.data.length && <p role="status">No members found. Try another name or check the email or ID.</p>}
    {result?.data.map(person => <Link className="work-panel people-result" key={person.id} to={`/people/${person.id}`}>
      <div><strong>{person.name}</strong>{person.id === user.id && ' (you)'}<small>{person.id}</small></div>
      <RatingSummary ratings={person.ratings} />
    </Link>)}
    {result?.more && <button className="category-tab" disabled={busy} onClick={() => search(result.data.length)}>Show more</button>}
    <div className="work-actions"><Link className="text-link" to={`/people/${user.id}`}>My public profile and ID →</Link></div>
  </section>;
}

function PublicProfile({ id, user }) {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const controller = new AbortController();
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
      <Link className="button button-small find-people" to="/people">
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
