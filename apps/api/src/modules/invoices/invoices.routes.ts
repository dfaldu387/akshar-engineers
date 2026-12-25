import { Router, type Request, type Response } from 'express';
import { externalInvoiceSchema, invoiceSchema, receiptListQuerySchema } from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { invoicesService } from './invoices.service.js';

export const invoicesRouter = Router();
invoicesRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /invoices:
 *   get:
 *     tags: [Invoices]
 *     summary: Tax invoices, cancelled ones included
 *     responses:
 *       200: { description: Paginated invoices }
 *   post:
 *     tags: [Invoices]
 *     summary: Invoice one or more dispatches of a customer. A blank invoiceNo continues the series.
 *     responses:
 *       201: { description: Tax invoice }
 *       400: { $ref: '#/components/responses/ValidationError' }
 * /invoices/unbilled:
 *   get:
 *     tags: [Invoices]
 *     summary: Dispatches waiting to be invoiced
 *     responses:
 *       200: { description: Dispatches }
 * /invoices/dispatches/{id}:
 *   put:
 *     tags: [Invoices]
 *     summary: Mark a dispatch as invoiced outside this system, or clear that with a blank number
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Saved }
 *       409: { $ref: '#/components/responses/Conflict' }
 * /invoices/{id}:
 *   get:
 *     tags: [Invoices]
 *     summary: Tax invoice with items and GST. Invoices cannot be edited, only cancelled.
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Tax invoice }
 * /invoices/{id}/cancel:
 *   post:
 *     tags: [Invoices]
 *     summary: Cancel an invoice; its dispatches can be invoiced again
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Tax invoice }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
invoicesRouter.get(
  '/',
  requirePermission('invoices.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { items, meta } = await invoicesService.list(parse(receiptListQuerySchema, req.query));
    sendOk(res, items, 200, meta);
  }),
);
invoicesRouter.get(
  '/unbilled',
  requirePermission('invoices.view'),
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await invoicesService.unbilled())),
);
invoicesRouter.post(
  '/',
  requirePermission('invoices.create'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await invoicesService.create(parse(invoiceSchema, req.body), req), 201),
  ),
);
invoicesRouter.put(
  '/dispatches/:id',
  requirePermission('invoices.create'),
  asyncRoute(async (req: Request, res: Response) => {
    await invoicesService.setExternal(uuidParam(req), parse(externalInvoiceSchema, req.body), req);
    sendOk(res, null);
  }),
);
invoicesRouter.get(
  '/:id',
  requirePermission('invoices.view'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await invoicesService.get(uuidParam(req)))),
);
invoicesRouter.post(
  '/:id/cancel',
  requirePermission('invoices.delete'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await invoicesService.cancel(uuidParam(req), req))),
);
