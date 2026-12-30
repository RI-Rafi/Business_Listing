// Backend → server/src/modules/businesses/product-photos.js → saveProductWithPhotos applies these choices on save.
// Database → database/migrations/007_product_photo_ids.sql defines the UUID used for removal.
// Database → database/migrations/008_listing_thumbnails.sql allows one selected cover per product.
export default function SavedProductPhotos({ photos, urlFor, onEnlarge, onRemove, hasRemovals, thumbnailChoice, onThumbnail }) {
  return (
    <fieldset className="saved-product-photos">
      <legend>Saved photos</legend>
      <div className="saved-photo-list">
        {photos.map(photo => (
          <div className="saved-photo" key={photo.id}>
            <button type="button" className="photo-preview" aria-label={`Enlarge photo ${photo.position}`}
              onClick={() => onEnlarge(photo)}>
              <img alt={`Item photo ${photo.position}`} src={urlFor(photo)} />
            </button>
            {onThumbnail && <label className="thumbnail-choice">
              <input type="radio" name="item-thumbnail" checked={thumbnailChoice === photo.id} onChange={() => onThumbnail(photo.id)} />
              Use as thumbnail
            </label>}
            <button type="button" className="category-tab" aria-label={`Remove photo ${photo.position}`}
              onClick={() => onRemove(photo.id)}>Remove</button>
          </div>
        ))}
      </div>
      {hasRemovals && <small role="status">Save your changes to remove the selected photos.</small>}
    </fieldset>
  );
}
