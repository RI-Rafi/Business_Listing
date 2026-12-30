import { useRef, useState } from 'react';
import { useFilePreview } from './BusinessThumbnail.jsx';

export function productFormData(item, photos, thumbnail) {
  // Send product fields and binary files together as multipart/form-data.
  const data = new FormData();
  for (const [key, value] of Object.entries(item)) data.append(key, value);
  // Repeat 'photos' to match Multer's .array() field in the backend.
  // Backend → server/src/modules/businesses/product-photos.js → readProductPhotos
  for (const photo of photos) data.append('photos', photo);
  // Saved thumbnails have a UUID. A new file has only its index until the server inserts it.
  if (typeof thumbnail === 'string') data.append('thumbnail', thumbnail);
  else if (photos.includes(thumbnail)) data.append('thumbnail', `new:${photos.indexOf(thumbnail)}`);
  return data;
}

function UploadPreview({ file }) {
  const url = useFilePreview(file);
  return url && <img className="upload-thumbnail" src={url} alt={file.name} />;
}

export default function ProductPhotoPicker({ photos, onChange, savedCount = 0, thumbnailChoice, onThumbnail }) {
  const input = useRef(null);
  const [error, setError] = useState('');
  // Count saved photos and unsaved selections together so editing cannot exceed three slots.
  // Backend → server/src/modules/businesses/product-photos.js checks uploads, free slots and GET positions.
  // Database → database/migrations/006_product_photos.sql checks position, content_type and byte length.
  const remaining = 3 - savedCount - photos.length;

  function addFiles(event) {
    const files = Array.from(event.target.files);
    // Reset the input so selecting the same file again triggers onChange.
    event.target.value = '';
    if (files.length > remaining) {
      setError(`You can add ${remaining} more ${remaining === 1 ? 'photo' : 'photos'}.`);
      return;
    }
    // File.size is in bytes. Reject the whole selection if any file is empty or over 8 MiB.
    if (files.some(file => !file.size || file.size > 8 * 1024 * 1024)) {
      setError('Choose nonempty photos of up to 8 MiB each.');
      return;
    }
    setError('');
    // Keep the File objects in the parent’s React state until the owner presses Save item.
    onChange([...photos, ...files]);
  }

  return (
    <div className="product-photo-picker">
      {/* accept guides the file picker. Sharp checks the actual image format on the server. */}
      <input hidden type="file" ref={input} multiple accept="image/jpeg,image/png,image/webp" onChange={addFiles} />
      <button type="button" className="category-tab" disabled={!remaining} onClick={() => input.current.click()}>Add a photo</button>
      <small>{savedCount + photos.length} of 3 photos · JPEG, PNG or WebP · 8 MiB each</small>
      {photos.map((file, index) => (
        <div key={index}>
          <UploadPreview file={file} />
          {file.name}{' '}
          <label className="thumbnail-choice">
            <input type="radio" name="item-thumbnail" checked={file === (thumbnailChoice ?? (!savedCount ? photos[0] : null))}
              onChange={() => onThumbnail(file)} />Use as thumbnail
          </label>
          <button type="button" aria-label={`Remove ${file.name}`} onClick={() => {
            if (file === thumbnailChoice) onThumbnail(null);
            onChange(photos.filter((_, i) => i !== index));
            setError('');
          }}>Remove</button>
        </div>
      ))}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}
