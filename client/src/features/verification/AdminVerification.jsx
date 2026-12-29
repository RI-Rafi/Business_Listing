import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../api/http.js';
import VerificationStatus from './VerificationStatus.jsx';
import { identification } from './identification.js';

function Evidence({ shop, kind }) {
  if (!shop.submission_id) return <p>No verification documents have been submitted for this shop.</p>;
  switch (kind) {
    case 'email': return <>
      <strong className="verification-status verified">Email OTP verified</strong>
      <h3>{shop.email}</h3>
      <p>Code confirmed on {new Date(shop.verified_at).toLocaleString()}</p>
      <p>Account email · {shop.owner_email}</p>
      {shop.rejection_reason && <p>Previous feedback · {shop.rejection_reason}</p>}
    </>;
    case 'shop': return shop.shop_photos.map((src, index) => <img className="proof-image" key={index} src={src} alt={`Shop photo ${index + 1}`} />);
    case 'location': return <>
      <h3>{shop.latitude.toFixed(6)}, {shop.longitude.toFixed(6)}</h3>
      {shop.accuracy != null && <p>Device accuracy ±{Math.round(shop.accuracy)} m</p>}
      <p>Listed address · {shop.address}, {shop.city}</p>
      {shop.pin_lat != null && <p>Listing pin · {shop.pin_lat}, {shop.pin_lng}</p>}
      <a className="text-link" href={`https://www.google.com/maps/search/?api=1&query=${shop.latitude},${shop.longitude}`}
        target="_blank" rel="noopener noreferrer">Open location on Google Maps ↗</a>
    </>;
    default: return <img className="proof-image" src={shop[kind + '_photo']} alt={identification[kind]} />;
  }
}

export function ReviewDialog({ businessId, onClose, onDecision }) {
  const dialog = useRef(null);
  const [shop, setShop] = useState(null);
  const [step, setStep] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = `/admin/verifications/${businessId}`;
  const docs = Object.keys(identification).filter(key => shop?.[key + '_photo']);
  const steps = ['email', ...docs, 'shop', 'location'];
  const labels = { email: 'Gmail verification', ...identification, shop: 'Shop photos', location: 'Live location' };
  useEffect(() => {
    dialog.current.showModal();
    const controller = new AbortController();
    apiRequest(path, { signal: controller.signal })
      .then(result => setShop(result.shop))
      .catch(err => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [path]);

  async function decide(action) {
    if (busy) return;
    if (feedback && !reason.trim()) return setError('Explain what the owner needs to provide.');
    setBusy(true);
    setError('');
    try {
      const { business } = await apiRequest(path, {
        method: 'PATCH', body: JSON.stringify({ action, submissionId: shop.submission_id, reason: reason.trim() }),
      });
      onDecision(business, action);
      onClose();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  function move(delta) {
    setStep(current => Math.max(0, Math.min(steps.length - 1, current + delta)));
  }
  return <dialog ref={dialog} className="verification-modal" aria-label="Verification details"
    onCancel={e => { if (busy) e.preventDefault(); }} onClose={onClose}
    onKeyDown={e => {
      if (e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
    }}>
    <div className="verification-heading">
      <h2>{shop?.name || 'Verification details'}</h2>
      <button className="category-tab" disabled={busy} onClick={onClose}>Close</button>
    </div>
    {!shop && !error && <p role="status">Loading evidence…</p>}
    {shop && <>
      <div className="verification-actions">
        <VerificationStatus shop={shop} />
        <Link className="text-link" to={`/businesses/${businessId}`} onClick={onClose}>View virtual shop ↗</Link>
      </div>
      {shop.submission_id && <div className="proof-navigation">
        <button className="category-tab" aria-label="Previous step" disabled={step === 0} onClick={() => move(-1)}>←</button>
        <strong aria-live="polite">{step + 1} / {steps.length} · {labels[steps[step]]}</strong>
        <button className="category-tab" aria-label="Next step" disabled={step === steps.length - 1} onClick={() => move(1)}>→</button>
      </div>}
      <div className="proof-content" key={step}>
        <Evidence shop={shop} kind={steps[step]} />
      </div>
      {shop.verification_pending && (feedback ? <>
        <label>{feedback === 'request' ? 'Which additional documents should the owner upload?' : 'Reason for rejection and resubmission instructions'}
          <textarea autoFocus rows={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} />
        </label>
        <div className="verification-actions">
          <button className="category-tab" disabled={busy} onClick={() => { setFeedback(''); setReason(''); setError(''); }}>Cancel</button>
          <button className="category-tab" disabled={busy || !reason.trim()} onClick={() => decide(feedback)}>
            {feedback === 'request' ? 'Send request to owner' : 'Reject and notify owner'}
          </button>
        </div>
      </> : <div className="verification-actions">
        <button className="button button-small approve-business" disabled={busy} onClick={() => decide('verify')}>Verified</button>
        <button className="category-tab" disabled={busy} onClick={() => setFeedback('request')}>Request more documents</button>
        <button className="remove-action" disabled={busy} onClick={() => setFeedback('reject')}>Reject</button>
      </div>)}
    </>}
    {error && <p role="alert" className="form-error">{error}</p>}
  </dialog>;
}

export default function AdminVerification({ business, onDecision }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function change(action) {
    if (business.verification_pending) return setOpen(true);
    const prompt = action === 'verify' ? 'Verify and publish' : 'Revoke verification for';
    if (!window.confirm(`${prompt} “${business.name}” and notify the owner?`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest(`/admin/verifications/${business.id}`, { method: 'PATCH', body: JSON.stringify({ action }) });
      onDecision(result.business);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <section className="verification-card">
    <p className="eyebrow">Administrator</p>
    <div className="verification-actions">
      <button className="button button-small approve-business" disabled={busy || business.is_verified || (business.status === 'pending' && !business.verification_pending)} onClick={() => change('verify')}>Verified</button>
      <button className="remove-action" disabled={busy || !business.is_verified} onClick={() => change('revoke')}>Revoke verification</button>
      <button className="category-tab" onClick={() => setOpen(true)}>Verification details</button>
    </div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {open && <ReviewDialog businessId={business.id} onClose={() => setOpen(false)} onDecision={onDecision} />}
  </section>;
}
