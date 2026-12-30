import { Link } from 'react-router-dom';

export default function BusinessMapLink({ business }) {
  // MapPage.jsx reads ?business= from this link, selects the matching marker and opens its popup.
  if (business.latitude != null && business.longitude != null) {
    return <Link className="map-link" to={'/map?business=' + business.id}>See on map</Link>;
  }
  // When coordinates are missing, only an address can provide a Google Maps search link.
  if (!business.address?.trim()) return null;
  const query = [business.address, business.city, 'Bangladesh'].filter(Boolean).join(', ');
  return <a className="map-link" href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(query)}>See on map</a>;
}
