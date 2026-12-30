CREATE TABLE IF NOT EXISTS product_photos (
  -- Each photo belongs to one product. Deleting the product row also deletes its photos.
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  position SMALLINT NOT NULL CHECK (position BETWEEN 1 AND 3),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  -- Store the original bytes. The size check allows nonempty files up to 8 MiB.
  image_data BYTEA NOT NULL CHECK (octet_length(image_data) BETWEEN 1 AND 8388608),
  -- One photo per slot per product. Together with the position range this caps the gallery at three.
  PRIMARY KEY (product_id, position)
);
