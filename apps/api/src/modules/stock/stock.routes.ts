import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  materialIssueSchema,
  openingStockSchema,
  receiptListQuerySchema,
  stockCountSchema,
  stockListQuerySchema,
} from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { stockService } from './stock.service.js';

export const stockRouter = Router();
stockRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /stock:
 *   get:
 *     tags: [Stock]
 *     summary: Material lots with their balance, and totals for the whole search
 *     description: Values are null without purchase.view.
 *     responses:
 *       200: { description: Paginated stock lots }
 *   post:
 *     tags: [Stock]
 *     summary: Enter opening stock. Material bought later comes in through goods receipts.
 *     responses:
 *       201: { description: Stock lot }
 * /stock/{id}:
 *   get:
 *     tags: [Stock]
 *     summary: Stock lot with every movement
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Stock lot }
 * /stock/{id}/counts:
 *   post:
 *     tags: [Stock]
 *     summary: Correct the balance to a physical count
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       201: { description: Stock lot }
 */
stockRouter.get(
  '/',
  requirePermission('stock.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { data, meta } = await stockService.list(parse(stockListQuerySchema, req.query), req);
    sendOk(res, data, 200, meta);
  }),
);
stockRouter.post(
  '/',
  requirePermission('stock.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await stockService.addOpening(parse(openingStockSchema, req.body), req), 201),
  ),
);
stockRouter.get(
  '/:id',
  requirePermission('stock.view'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await stockService.get(uuidParam(req), req))),
);
stockRouter.post(
  '/:id/counts',
  requirePermission('stock.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await stockService.count(uuidParam(req), parse(stockCountSchema, req.body), req), 201),
  ),
);

export const materialIssuesRouter = Router();
materialIssuesRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /material-issues:
 *   get:
 *     tags: [Stock]
 *     summary: Material issued to and returned from work orders
 *     responses:
 *       200: { description: Paginated material issues }
 *   post:
 *     tags: [Stock]
 *     summary: Issue material to a work order, or return surplus. Updates the route card.
 *     responses:
 *       201: { description: Material issue }
 *       400: { $ref: '#/components/responses/ValidationError' }
 * /material-issues/jobs:
 *   get:
 *     tags: [Stock]
 *     summary: Work orders that can be given material, or that hold some to return
 *     parameters:
 *       - { name: kind, in: query, schema: { type: string, enum: [issue, return] } }
 *     responses:
 *       200: { description: Work orders }
 * /material-issues/job:
 *   get:
 *     tags: [Stock]
 *     summary: What a work order needs, has been given and could return
 *     parameters:
 *       - { name: woNo, in: query, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Job }
 * /material-issues/{id}/cancel:
 *   post:
 *     tags: [Stock]
 *     summary: Cancel an issue or return and put the stock back as it was
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Material issue }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
materialIssuesRouter.get(
  '/',
  requirePermission('stock.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { items, meta } = await stockService.listIssues(parse(receiptListQuerySchema, req.query));
    sendOk(res, items, 200, meta);
  }),
);
materialIssuesRouter.post(
  '/',
  requirePermission('stock.record'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await stockService.createIssue(parse(materialIssueSchema, req.body), req), 201),
  ),
);
materialIssuesRouter.get(
  '/jobs',
  requirePermission('stock.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { kind } = parse(z.object({ kind: z.enum(['issue', 'return']).default('issue') }), req.query);
    sendOk(res, await stockService.issueJobs(kind));
  }),
);
materialIssuesRouter.get(
  '/job',
  requirePermission('stock.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { woNo } = parse(z.object({ woNo: z.string().trim().min(1).max(30).toUpperCase() }), req.query);
    sendOk(res, await stockService.issueJob(woNo));
  }),
);
materialIssuesRouter.get(
  '/:id',
  requirePermission('stock.view'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await stockService.getIssue(uuidParam(req)))),
);
materialIssuesRouter.post(
  '/:id/cancel',
  requirePermission('stock.delete'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await stockService.cancelIssue(uuidParam(req), req))),
);
