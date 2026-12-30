ALTER TABLE product_photos ADD COLUMN IF NOT EXISTS is_thumbnail BOOLEAN NOT NULL DEFAULT FALSE;
-- Only rows marked as thumbnails participate, so each product can have at most one chosen cover.
CREATE UNIQUE INDEX IF NOT EXISTS product_photos_one_thumbnail
  ON product_photos (product_id) WHERE is_thumbnail;

-- Return the chosen photo’s ID and position, falling back to the first available slot.
CREATE OR REPLACE FUNCTION product_thumbnail(item_id UUID) RETURNS JSONB
LANGUAGE SQL STABLE AS $$
  SELECT jsonb_build_object('id', id, 'position', position)
  FROM product_photos WHERE product_id = item_id
  ORDER BY is_thumbnail DESC, position LIMIT 1
$$;
