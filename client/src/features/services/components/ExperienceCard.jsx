import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { elapsed } from '../workTime.js';
import { drawExperience } from './drawExperience.js';
import { scoreLabel } from './ServiceRating.jsx';

export default function ExperienceCard({ person, shareable = false }) {
  const [notice, setNotice] = useState('');
  const canvas = useRef(null);
  // The card link, clipboard and QR point to the same member profile. A localhost URL only works on the host device.
  const path = '/people/' + person.user_id;
  const url = window.location.origin + path;
  const { name, business, role, finishedSeconds, jobs, ratings } = person;
  // Draw the card before the browser paints. drawExperience.js controls the exported artwork and work.css sizes the preview.
  useLayoutEffect(() => {
    drawExperience(canvas.current, person, url);
  }, [person, url]);

  async function share(download) {
    setNotice('');
    try {
      // Encode the current canvas as a PNG in the browser. The file includes the visible work details even for a private history.
      const blob = await new Promise(resolve => canvas.current.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Image unavailable');
      const file = new File([blob], 'service-experience.png', { type: 'image/png' });
      if (!download && navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: name + ' · ' + role + ' at ' + business });
        return;
      }
      // Download directly when requested or when native file sharing is unavailable. Release the temporary URL afterwards.
      const link = document.createElement('a');
      link.download = file.name;
      link.href = URL.createObjectURL(file);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setNotice('PNG saved. You can attach it to a social post.');
    } catch (error) {
      if (error.name !== 'AbortError') setNotice('Could not share the image. Try downloading the card.');
    }
  }
  async function copyProfile() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Public profile link copied.');
    } catch { setNotice('Copy this profile link — ' + url); }
  }

  return <div>
    <Link to={path} className="experience-card">
      <canvas ref={canvas} role="img"
        aria-label={`${name}, ${role} at ${business}. ${scoreLabel(ratings)} from ${ratings.count} ratings. ${jobs} completed services, ${elapsed(finishedSeconds)} worked. View public profile.`} />
    </Link>
    {shareable && <>
      <div className="work-actions">
        <button className="button button-small" onClick={() => share(false)}>Share card</button>
        <button className="category-tab" onClick={() => share(true)}>Download PNG</button>
        <button className="text-link" onClick={copyProfile}>Copy profile link</button>
      </div>
      <small>Sharing the image shares the work shown above. Ratings are always public. Your history setting stays the same.</small>
      {notice && <p role="status">{notice}</p>}
    </>}
  </div>;
}
