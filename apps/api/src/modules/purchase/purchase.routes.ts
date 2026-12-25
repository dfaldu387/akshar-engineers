import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { goodsReceiptSchema, orderListQuerySchema, purchaseOrderSchema, receiptListQuerySchema } from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { purchaseService } from './purchase.service.js';

export const purchaseOrdersRouter = Router();
purchaseOrdersRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /purchase-orders:
 *   get:
 *     tags: [Purchase]
 *     summary: Purchase orders with search, status and overdue filters
 *     responses:
 *       200: { description: Paginated purchase orders }
 *   post:
 *     tags: [Purchase]
 *     summary: Create a purchase order. A blank poNo takes the next number of the financial year.
 *     responses:
 *       201: { description: Purchase order }
 *       409: { $ref: '#/components/responses/Conflict' }
 * /purchase-orders/open-lines:
 *   get:
 *     tags: [Purchase]
 *     summary: Items still to be received from a supplier
 *     parameters:
 *       - { name: supplierId, in: query, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Open order lines }
 */
purchaseOrdersRouter.get(
  '/',
  requirePermission('purchase.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { items, meta } = await purchaseService.list(parse(orderListQuerySchema, req.query));
    sendOk(res, items, 200, meta);
  }),
);
purchaseOrdersRouter.post(
  '/',
  requirePermission('purchase.create'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await purchaseService.create(parse(purchaseOrderSchema, req.body), req), 201),
  ),
);
purchaseOrdersRouter.get(
  '/open-lines',
  requirePermission('purchase.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { supplierId } = parse(z.object({ supplierId: z.uuid() }), req.query);
    sendOk(res, await purchaseService.openLines(supplierId));
  }),
);

/**
 * @openapi
 * /purchase-orders/{id}:
 *   parameters:
 *     - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *   get:
 *     tags: [Purchase]
 *     summary: Purchase order with items, received quantities, receipts and totals
 *     responses:
 *       200: { description: Purchase order }
 *       404: { $ref: '#/components/responses/NotFound' }
 *   put:
 *     tags: [Purchase]
 *     summary: Replace the order header and items
 *     responses:
 *       200: { description: Purchase order }
 *       409: { $ref: '#/components/responses/Conflict' }
 * /purchase-orders/{id}/{action}:
 *   post:
 *     tags: [Purchase]
 *     summary: Cancel, close (short supply) or reopen an order
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *       - { name: action, in: path, required: true, schema: { type: string, enum: [cancel, close, reopen] } }
 *     responses:
 *       200: { description: Purchase order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
purchaseOrdersRouter.get(
  '/:id',
  requirePermission('purchase.view'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await purchaseService.get(uuidParam(req)))),
);
purchaseOrdersRouter.put(
  '/:id',
  requirePermission('purchase.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await purchaseService.update(uuidParam(req), parse(purchaseOrderSchema, req.body), req)),
  ),
);
for (const action of ['cancel', 'close', 'reopen'] as const) {
  purchaseOrdersRouter.post(
    `/:id/${action}`,
    requirePermission(action === 'cancel' ? 'purchase.delete' : 'purchase.edit'),
    asyncRoute(async (req: Request, res: Response) =>
      sendOk(res, await purchaseService.setState(uuidParam(req), action, req)),
    ),
  );
}

export const goodsReceiptsRouter = Router();
goodsReceiptsRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /goods-receipts:
 *   get:
 *     tags: [Purchase]
 *     summary: Goods receipt notes; search also covers heat and batch numbers
 *     responses:
 *       200: { description: Paginated goods receipts }
 *   post:
 *     tags: [Purchase]
 *     summary: Receive goods against one or more open orders of a supplier
 *     responses:
 *       201: { description: Goods receipt }
 *       409: { $ref: '#/components/responses/Conflict' }
 * /goods-receipts/{id}/cancel:
 *   post:
 *     tags: [Purchase]
 *     summary: Cancel a receipt; its quantities go back to pending
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Goods receipt }
 */
goodsReceiptsRouter.get(
  '/',
  requirePermission('purchase.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { items, meta } = await purchaseService.listReceipts(parse(receiptListQuerySchema, req.query));
    sendOk(res, items, 200, meta);
  }),
);
goodsReceiptsRouter.post(
  '/',
  requirePermission('purchase.record'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await purchaseService.receive(parse(goodsReceiptSchema, req.body), req), 201),
  ),
);
goodsReceiptsRouter.get(
  '/:id',
  requirePermission('purchase.view'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await purchaseService.getReceipt(uuidParam(req)))),
);
goodsReceiptsRouter.post(
  '/:id/cancel',
  requirePermission('purchase.delete'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await purchaseService.cancelReceipt(uuidParam(req), req)),
  ),
);
