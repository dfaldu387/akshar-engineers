import { Router, type Request, type Response } from 'express';
import { dispatchSchema, lineRemarkSchema, orderListQuerySchema, salesOrderSchema } from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { salesService } from './sales.service.js';

export const salesOrdersRouter = Router();
salesOrdersRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /sales-orders:
 *   get:
 *     tags: [Sales]
 *     summary: Sales orders with search, status and overdue filters
 *     responses:
 *       200: { description: Paginated sales orders }
 *   post:
 *     tags: [Sales]
 *     summary: Create a sales order. A blank orderNo takes the next number.
 *     responses:
 *       201: { description: Sales order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
salesOrdersRouter.get(
  '/',
  requirePermission('sales.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { items, meta } = await salesService.list(parse(orderListQuerySchema, req.query));
    sendOk(res, items, 200, meta);
  }),
);
salesOrdersRouter.post(
  '/',
  requirePermission('sales.create'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await salesService.create(parse(salesOrderSchema, req.body), req), 201),
  ),
);

/**
 * @openapi
 * /sales-orders/{id}:
 *   parameters:
 *     - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *   get:
 *     tags: [Sales]
 *     summary: Order with items, linked work orders, dispatches and totals
 *     responses:
 *       200: { description: Sales order }
 *       404: { $ref: '#/components/responses/NotFound' }
 *   put:
 *     tags: [Sales]
 *     summary: Replace the order header and items
 *     responses:
 *       200: { description: Sales order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
salesOrdersRouter.get(
  '/:id',
  requirePermission('sales.view'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await salesService.get(uuidParam(req)))),
);
salesOrdersRouter.put(
  '/:id',
  requirePermission('sales.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await salesService.update(uuidParam(req), parse(salesOrderSchema, req.body), req)),
  ),
);

/**
 * @openapi
 * /sales-orders/{id}/lines/{lineId}:
 *   patch:
 *     tags: [Sales]
 *     summary: Set the remark of one item, printed on the sales order
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *       - { name: lineId, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Sales order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
salesOrdersRouter.patch(
  '/:id/lines/:lineId',
  requirePermission('sales.edit'),
  asyncRoute(async (req: Request, res: Response) => {
    const { remark } = parse(lineRemarkSchema, req.body);
    sendOk(res, await salesService.setRemark(uuidParam(req), uuidParam(req, 'lineId'), remark ?? null, req));
  }),
);

/**
 * @openapi
 * /sales-orders/{id}/{action}:
 *   post:
 *     tags: [Sales]
 *     summary: Cancel, close (short supply) or reopen an order
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *       - { name: action, in: path, required: true, schema: { type: string, enum: [cancel, close, reopen] } }
 *     responses:
 *       200: { description: Sales order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
for (const action of ['cancel', 'close', 'reopen'] as const) {
  salesOrdersRouter.post(
    `/:id/${action}`,
    requirePermission(action === 'cancel' ? 'sales.delete' : 'sales.edit'),
    asyncRoute(async (req: Request, res: Response) =>
      sendOk(res, await salesService.setState(uuidParam(req), action, req)),
    ),
  );
}

/**
 * @openapi
 * /sales-orders/{id}/dispatches:
 *   post:
 *     tags: [Sales]
 *     summary: Record a dispatch (DELETE /sales-orders/{id}/dispatches/{dispatchId} removes one)
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       201: { description: Sales order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
salesOrdersRouter.post(
  '/:id/dispatches',
  requirePermission('sales.record'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await salesService.dispatch(uuidParam(req), parse(dispatchSchema, req.body), req), 201),
  ),
);
salesOrdersRouter.delete(
  '/:id/dispatches/:dispatchId',
  requirePermission('sales.record'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await salesService.removeDispatch(uuidParam(req), uuidParam(req, 'dispatchId'), req)),
  ),
);
