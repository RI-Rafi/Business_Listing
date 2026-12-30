import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Both MapPage.jsx and BusinessPinMap.jsx start here without a selected point. Leaflet uses [lat, lng].
export const DHAKA_CENTER = [23.7806, 90.4075];

export function addBusinessMapTiles(map) {
  // These tiles draw the background. The business markers come from our own API.
  // Vite exposes this key to the browser. With no key configured we request OpenStreetMap tiles directly.
  const key = import.meta.env.VITE_GEOAPIFY_KEY;
  const url = key
    ? `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${key}`
    : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  // Leaflet replaces {z} with the zoom and {x}/{y} with the tile column and row.
  L.tileLayer(url, {
    maxZoom: 18,
    updateWhenIdle: true,
    updateWhenZooming: false,
    keepBuffer: 1,
    attribution: (key ? '© Geoapify, ' : '') + '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
}
