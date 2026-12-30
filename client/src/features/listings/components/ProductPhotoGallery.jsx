import { useEffect, useRef, useState } from 'react';
import { API_URL, apiRequest } from '../../../api/http.js';
import { trackShopInteraction } from '../../../api/analytics.js';
import SavedProductPhotos from './SavedProductPhotos.jsx';
import './product-photos.css';

// Private previews need a bearer token. Fetch the bytes first, then give <img> a temporary Blob URL.
// Backend → server/src/modules/businesses/business.repository.js → visibleShopSql controls access to pending shops.
async function previewUrl(url, signal) {
  const token = localStorage.getItem('local-listing-token');
  const response = await fetch(url, { signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error('Unable to load this private photo.');
  const blob = await response.blob();
  signal.throwIfAborted();
  return URL.createObjectURL(blob);
}

function PrivateThumbnail({ url, name }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    let preview;
    previewUrl(url, controller.signal).then(value => { preview = value; setSrc(value); }).catch(() => setSrc(null));
    return () => {
      controller.abort();
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [url]);
  return src && <img className="item-thumbnail" src={src} alt={name} />;
}

export function ItemThumbnail({ businessId, product }) {
  const photo = product.thumbnail;
  if (!photo) return null;
  // size=thumbnail asks Sharp for a smaller WebP preview of the chosen cover.
  // Database → database/migrations/008_listing_thumbnails.sql selects the cover ID and position.
  // Backend → server/src/modules/businesses/product-photos.js → getProductPhoto resizes the image on demand.
  const url = `${API_URL}/businesses/${businessId}/products/${product.id}/photos/${photo.position}?id=${photo.id}&size=thumbnail`;
  if (product.private_preview) return <PrivateThumbnail url={url} name={product.name} />;
  return <img className="item-thumbnail" src={url} alt={product.name} loading="lazy" />;
}

export function useItemInspection(businessId, source = 'shop_detail') {
  // One selected product ID per page lets opening another item close the previous gallery.
  const [selected, setSelected] = useState(null);
  function toggle(productId) {
    if (selected !== productId && source) {
      trackShopInteraction(businessId, 'product_inspect', { productId }, source);
    }
    setSelected(selected === productId ? null : productId);
  }
  return { selected, toggle };
}

export function InspectItemPhotos({ businessId, product, inspection }) {
  const open = inspection.selected === product.id;
  return (
    <>
      <button type="button" className="category-tab inspect-item-toggle" aria-expanded={open}
        onClick={() => inspection.toggle(product.id)}>Inspect item</button>
      {open && <ProductPhotoGallery businessId={businessId} product={product} />}
    </>
  );
}

export default function ProductPhotoGallery({ businessId, product, removedIds = [], onRemove, thumbnailChoice, onThumbnail }) {
  const path = `/businesses/${businessId}/products/${product.id}/photos`;
  const [savedPhotos, setPhotos] = useState(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [zoom, setZoom] = useState(null);
  const dialog = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    const previews = [];
    const { signal } = controller;
    // GET /photos returns metadata. Each public image loads separately through its src URL.
    // API → server/src/modules/businesses/business.routes.js maps /photos and /photos/:position.
    // Backend → server/src/modules/businesses/product-photos.js → listProductPhotos orders rows by position.
    apiRequest(path, { signal })
      .then(async ({ photos }) => {
        for (const photo of photos) {
          if (!photo.private_preview) continue;
          photo.preview = await previewUrl(`${API_URL}${path}/${photo.position}?id=${photo.id}`, signal);
          previews.push(photo.preview);
        }
        if (!signal.aborted) setPhotos(photos);
      })
      .catch(err => { if (!signal.aborted) setError(err.message); });
    // On close or product change, stop pending requests and release private preview URLs.
    return () => { controller.abort(); previews.forEach(url => URL.revokeObjectURL(url)); };
  }, [path]);

  if (error) return <p className="form-error" role="alert">{error}</p>;
  if (!savedPhotos) return <p role="status">Loading photos…</p>;
  if (!savedPhotos.length) return onRemove ? null : <p>No photos for this item yet.</p>;
  const photos = savedPhotos.filter(photo => !removedIds.includes(photo.id));
  // The array index is zero-based. The database position can skip a slot after a deletion.
  // Database → database/migrations/007_product_photo_ids.sql supplies the UUID used in ?id= to detect replacements.
  const index = Math.max(0, photos.findIndex(photo => photo.id === selectedId));
  const urlFor = photo => photo.preview || `${API_URL}${path}/${photo.position}?id=${photo.id}`;   ////Photo retrieve
  const src = photos.length ? urlFor(photos[index]) : '';
  const alt = `${product.name}, photo ${index + 1} of ${photos.length}`;

  function enlarge(photo) {
    setSelectedId(photo.id);
    setZoom(null);
    dialog.current.showModal();
  }

  function navigate(step) {
    setZoom(null);
    // Adding the length before modulo wraps Previous from the first photo to the last.
    setSelectedId(photos[(index + step + photos.length) % photos.length].id);
  }

  function magnify(event) {
    // Measure the displayed image so zoom follows the pointer even when the browser scales the photo.
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setZoom({
      // Scale the preview width and center it on the pointer’s percentage across the original image.
      width: rect.width * 2.5,
      x: (event.clientX - rect.left) / rect.width * 100,
      y: (event.clientY - rect.top) / rect.height * 100,
    });
  }

  const selectedThumbnail = thumbnailChoice ?? (photos.some(photo => photo.id === product.thumbnail?.id) ? product.thumbnail.id : photos[0]?.id);
  const controls = (
    <div className="product-photo-controls">
      {photos.length > 1 && <button type="button" className="category-tab" aria-label="Previous photo" onClick={() => navigate(-1)}>←</button>}
      <span aria-live="polite">{index + 1} / {photos.length}</span>
      {photos.length > 1 && <button type="button" className="category-tab" aria-label="Next photo" onClick={() => navigate(1)}>→</button>}
      {/* Photo download reuses a private Blob URL or requests the public original with download=1. */}
      {/* Backend → server/src/modules/businesses/product-photos.js → getProductPhoto sets the filename with res.attachment(). */}
      {/* Database → database/migrations/006_product_photos.sql defines image_data (original bytes) and content_type. */}
      <a className="text-link" href={photos[index]?.preview || src + '&download=1'} download>Download photo</a>
    </div>
  );
  return (
    <section className="product-photo-gallery" aria-label={`Photos of ${product.name}`}>
      {onRemove ? (
        <SavedProductPhotos photos={photos} urlFor={urlFor} onEnlarge={enlarge} onRemove={onRemove}
          hasRemovals={removedIds.length > 0} thumbnailChoice={selectedThumbnail} onThumbnail={onThumbnail} />
      ) : (
        <>
          <button type="button" className="photo-preview inspect-photo" aria-label={`Enlarge ${alt}`} onClick={() => enlarge(photos[index])}>
            <img loading="lazy" src={src} alt={alt} />
          </button>
          {controls}
        </>
      )}
      {photos.length > 0 && <dialog ref={dialog} aria-label={`Enlarged photos of ${product.name}`} className="photo-dialog"
        onClose={() => setZoom(null)} onKeyDown={event => {
          if (event.key === 'ArrowRight') navigate(1);
          if (event.key === 'ArrowLeft') navigate(-1);
        }}>
        <div className="photo-dialog-heading">
          <strong>{product.name}</strong>
          <button type="button" className="category-tab" onClick={() => dialog.current.close()}>Close</button>
        </div>
        <div className="photo-viewer">
          <div className="photo-original">
            <img loading="lazy" src={src} alt={alt} onPointerDown={magnify} onPointerMove={magnify}
              onPointerLeave={event => {
                // A touchscreen sends pointerleave as soon as the finger lifts.
                if (event.pointerType !== 'touch') setZoom(null);
              }} />
          </div>
          <div className="photo-zoom-window" aria-hidden="true">
            {zoom ? <img src={src} alt="" style={{ width: zoom.width, transform: `translate(-${zoom.x}%, -${zoom.y}%)` }} />
              : <span>Hover or tap the photo to zoom</span>}
          </div>
        </div>
        {controls}
      </dialog>}
    </section>
  );
}
