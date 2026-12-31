import { Router, type Request, type Response } from 'express';
import { itemListQuerySchema, itemSchema } from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requireAnyPermission, requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { itemsService } from './items.service.js';

/**
 * @openapi
 * /items:
 *   get:
 *     tags: [Stock]
 *     summary: Finish products and raw materials, by `group` (GET /items/options returns every active one)
 *     responses:
 *       200: { description: Paginated parts and materials }
 *   post:
 *     tags: [Stock]
 *     summary: Add a part or material (PUT /items/{id} edits one)
 *     responses:
 *       201: { description: Part or material }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
export const itemsRouter = Router();
itemsRouter.use(asyncRoute(authenticate));
itemsRouter.get(
  '/',
  requirePermission('stock.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { items, meta } = await itemsService.list(parse(itemListQuerySchema, req.query));
    sendOk(res, items, 200, meta);
  }),
);
// The picker is on sales, purchase and work order forms too, whose users may not see the store.
itemsRouter.get(
  '/options',
  requireAnyPermission('sales.view', 'purchase.view', 'planning.view', 'stock.view'),
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await itemsService.options())),
);
itemsRouter.post(
  '/',
  requirePermission('stock.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await itemsService.save(null, parse(itemSchema, req.body), req), 201),
  ),
);
itemsRouter.put(
  '/:id',
  requirePermission('stock.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await itemsService.save(uuidParam(req), parse(itemSchema, req.body), req)),
  ),
);
