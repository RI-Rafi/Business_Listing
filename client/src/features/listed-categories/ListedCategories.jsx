import ItemHoverMenu from '../listings/components/ItemHoverMenu.jsx';
import { InspectItemPhotos, ItemThumbnail } from '../listings/components/ProductPhotoGallery.jsx';
import { descriptionPreview } from './catalog.js';
import './listed-categories.css';

export default function ListedCategories({ business, items, onShared, hash, inspection }) {
  if (!items.length) return null;
  return (
    <section className="listed-categories" aria-label="Listed Categories">
      <h2>Listed Categories</h2>
      <div className="directory-grid">
        {items.map(product => (
          <article key={product.id} className="directory-card listed-card" id={`item-${product.id}`}
            aria-current={hash === `#item-${product.id}` ? 'location' : undefined}>
            <ItemHoverMenu businessId={business.id} businessName={business.name} ownerId={business.owner_id}
              ownerName={business.owner_name} product={product} onShared={onShared} />
            <ItemThumbnail businessId={business.id} product={product} />
            <span className="listed-label">{product.category?.trim() || 'Haircut'}</span>
            <h3>{product.name}</h3>
            {product.description && <p>{inspection.selected === product.id ? product.description : descriptionPreview(product.description)}</p>}
            <div className="listed-card-footer">
              <strong>৳{Number(product.price)}</strong>
            </div>
            <InspectItemPhotos inspection={inspection} businessId={business.id} product={product} />
          </article>
        ))}
      </div>
    </section>
  );
}
