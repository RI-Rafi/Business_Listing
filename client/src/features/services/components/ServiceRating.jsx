import { useId, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import './service-rating.css';

export function scoreLabel(ratings) {
  return ratings?.count ? `${ratings.average.toFixed(1)} / 5` : 'No ratings yet';
}

export function RatingSummary({ ratings }) {
  return <span className="rating-summary">
    <span aria-hidden="true">★</span> {scoreLabel(ratings)}
    {ratings?.count > 0 && <span> · {ratings.count} {ratings.count === 1 ? 'rating' : 'ratings'}</span>}
  </span>;
}

export function RateService({ service, onRated }) {
  const group = useId();
  const [score, setScore] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(service.rating);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (!score || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await apiRequest(`/service-people/sessions/${service.id}/rating`, {
        method: 'POST', body: JSON.stringify({ rating: score }),
      });
      setSaved(result.rating);
      onRated();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  const rating = saved || service.rating;
  if (rating) return <strong className="rating-summary" role="status">
    <span aria-hidden="true">★</span> You rated this {rating} / 5
  </strong>;
  return <form className="rate-service" onSubmit={submit}>
    <fieldset disabled={saving}>
      <legend>Rate your service</legend>
      {[1,2,3,4,5].map(n => <label key={n} className={score >= n ? 'filled' : ''}>
        <input type="radio" name={group} value={n} checked={score === n} onChange={() => setScore(n)}
          aria-label={n + ' out of 5'} />
        <span aria-hidden="true">★</span>
      </label>)}
    </fieldset>
    <button className="button button-small" disabled={!score || saving}>
      {saving ? 'Saving…' : score ? `Submit ${score}/5` : 'Submit rating'}
    </button>
    <small>Public score · Your name stays private. You can rate once.</small>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}
