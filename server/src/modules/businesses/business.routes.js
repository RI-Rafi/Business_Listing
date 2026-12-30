import { getBusinessImage } from './business-images.js';
import { Router } from 'express';
import { z } from 'zod';
import { addBookmark, createBusiness, createProduct, decideMarketRequest, deleteBusiness, getBusiness, getFilterOptions, listBusinesses, listMarketItems, listMarketRequests, listMyBusinesses, listMyProducts, removeBookmark, requestMarketItem, requestProduct, saveMarketItems, updateBusiness, updateMarketItem, updateProduct } from './business.controller.js';
import { validate } from '../../middleware/validate.middleware.js';
import { optionalAuth, requireAuth } from '../../middleware/auth.middleware.js';
import { readProductPhotos, listProductPhotos, getProductPhoto } from './product-photos.js';
import { submitFeatureRequest } from './feature-request.js';

const router = Router();

// GET /api/businesses is shared by MapPage.jsx and the directory. URL query values arrive as strings.
// Zod converts prices and pagination to numbers before listBusinesses reads request.validated.query.
const listSchema = z.object({
  query: z.object({
    search: z.string().trim().max(100).optional().default(''),
    category: z.string().trim().max(100).optional().default(''),
    area: z.string().trim().max(100).optional().default(''),
    minPrice: z.coerce.number().min(0).optional(),
    maxPrice: z.coerce.number().min(0).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    offset: z.coerce.number().int().min(0).optional().default(0),
  }),
});

router.get('/', optionalAuth, validate(listSchema), listBusinesses);
router.get('/mine', requireAuth, listMyBusinesses);
// Express matches in order. A dynamic /:businessId first would treat "filters" as a shop ID.
router.get('/filters', getFilterOptions); // must stay above '/:businessId'
router.get('/:businessId/images/:kind', validate(z.object({
  params: z.object({ businessId: z.guid(), kind: z.enum(['logo', 'cover']) }),
})), getBusinessImage);
router.get('/:businessId', optionalAuth, getBusiness);
router.post('/:businessId/feature-requests', requireAuth, validate(z.object({
  params: z.object({ businessId: z.guid() }),
  body: z.strictObject({
    featureName: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(4000),
  }),
})), submitFeatureRequest);
router.post('/:businessId/bookmark', requireAuth, addBookmark);
router.delete('/:businessId/bookmark', requireAuth, removeBookmark);
// The business form saves its pin through these two routes. Both controllers call validLocation.
router.post('/', requireAuth, createBusiness);
router.put('/:businessId', requireAuth, updateBusiness);
router.delete('/:businessId', requireAuth, deleteBusiness);
router.get('/:businessId/products', optionalAuth, listMyProducts);
// Photo uploads use the product routes under /api/businesses. Express runs each handler in order.
router.post('/:businessId/products', requireAuth, readProductPhotos, createProduct);
router.put('/:businessId/products/:productId', requireAuth, readProductPhotos, updateProduct);
// GET /photos lists IDs and positions. GET /photos/:position returns image bytes.
// A public download uses the same image route with download=1.
router.get('/:businessId/products/:productId/photos', optionalAuth, listProductPhotos);
router.get('/:businessId/products/:productId/photos/:position', optionalAuth, getProductPhoto);
router.post('/:businessId/products/:itemId/requests', requireAuth, requestProduct);
router.get('/:businessId/market-items', optionalAuth, listMarketItems);
router.post('/:businessId/market-items/bulk', requireAuth, saveMarketItems);
// Market edits can remove saved photos or choose a cover by UUID through JSON.
router.patch('/:businessId/market-items/:itemId', requireAuth, updateMarketItem);
router.post('/:businessId/market-items/:itemId/requests', requireAuth, requestMarketItem);
router.get('/:businessId/market-requests', requireAuth, listMarketRequests);
router.patch('/:businessId/market-requests/:requestId', requireAuth, decideMarketRequest);

export default router;
