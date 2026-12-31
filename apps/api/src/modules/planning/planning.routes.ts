import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  stageActionSchema,
  stageLimitsSchema,
  workOrderCreateSchema,
  workOrderListQuerySchema,
  workOrderUpdateSchema,
} from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { sendOk } from '../../utils/response.js';
import { planningService } from './planning.service.js';

const uuidParam = (req: Request, name: string) => parse(z.uuid('Invalid id'), req.params[name]);

export const planningRouter = Router();
planningRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /planning/board:
 *   get:
 *     tags: [Planning]
 *     summary: Every open work order with its current stage, plus totals per stage
 *     responses:
 *       200: { description: Planning board }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
planningRouter.get(
  '/board',
  requirePermission('planning.view'),
  asyncRoute(async (_req: Request, res: Response) => {
    sendOk(res, await planningService.board());
  }),
);

/**
 * @openapi
 * /planning/stage-limits:
 *   put:
 *     tags: [Planning]
 *     summary: Set how many days a job may spend in each stage before it counts as stuck
 *     responses:
 *       200: { description: Saved }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
planningRouter.put(
  '/stage-limits',
  requirePermission('planning.edit'),
  asyncRoute(async (req: Request, res: Response) => {
    await planningService.setLimits(parse(stageLimitsSchema, req.body), req);
    sendOk(res, { saved: true });
  }),
);

export const workOrdersRouter = Router();
workOrdersRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /work-orders:
 *   get:
 *     tags: [Planning]
 *     summary: Work order register with search, state and stage filters
 *     parameters:
 *       - { name: search, in: query, schema: { type: string } }
 *       - { name: state, in: query, schema: { type: string, enum: [stuck, on_hold, running, waiting, completed, cancelled] } }
 *       - { name: stage, in: query, schema: { type: string, enum: [cutting, turning, milling, outsource, other, inspection, dispatch] } }
 *       - { name: page, in: query, schema: { type: integer, default: 1 } }
 *       - { name: pageSize, in: query, schema: { type: integer, default: 10, maximum: 100 } }
 *     responses:
 *       200: { description: Paginated work orders }
 *   post:
 *     tags: [Planning]
 *     summary: Raise a work order with its route
 *     responses:
 *       201: { description: Created work order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
workOrdersRouter.get(
  '/',
  requirePermission('planning.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const { items, meta } = await planningService.list(parse(workOrderListQuerySchema, req.query));
    sendOk(res, items, 200, meta);
  }),
);
workOrdersRouter.post(
  '/',
  requirePermission('planning.create'),
  asyncRoute(async (req: Request, res: Response) => {
    sendOk(res, await planningService.create(parse(workOrderCreateSchema, req.body), req), 201);
  }),
);

/**
 * @openapi
 * /work-orders/{id}:
 *   get:
 *     tags: [Planning]
 *     summary: Route card with every stage and its history
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Work order }
 *       404: { $ref: '#/components/responses/NotFound' }
 *   put:
 *     tags: [Planning]
 *     summary: Update the work order header
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Work order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
workOrdersRouter.get(
  '/:id',
  requirePermission('planning.view'),
  asyncRoute(async (req: Request, res: Response) => {
    sendOk(res, await planningService.get(uuidParam(req, 'id')));
  }),
);
workOrdersRouter.put(
  '/:id',
  requirePermission('planning.edit'),
  asyncRoute(async (req: Request, res: Response) => {
    sendOk(res, await planningService.update(uuidParam(req, 'id'), parse(workOrderUpdateSchema, req.body), req));
  }),
);

/**
 * @openapi
 * /work-orders/{id}/cancel:
 *   post:
 *     tags: [Planning]
 *     summary: Cancel an open work order (the record is kept)
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Work order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
workOrdersRouter.post(
  '/:id/cancel',
  requirePermission('planning.delete'),
  asyncRoute(async (req: Request, res: Response) => {
    sendOk(res, await planningService.cancel(uuidParam(req, 'id'), req));
  }),
);

/**
 * @openapi
 * /work-orders/{id}/stages/{stageId}/actions:
 *   post:
 *     tags: [Planning]
 *     summary: Record progress on a stage (start, edit, complete, hold, resume or reopen)
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *       - { name: stageId, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Work order }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
workOrdersRouter.post(
  '/:id/stages/:stageId/actions',
  requirePermission('planning.record'),
  asyncRoute(async (req: Request, res: Response) => {
    const input = parse(stageActionSchema, req.body);
    sendOk(res, await planningService.act(uuidParam(req, 'id'), uuidParam(req, 'stageId'), input, req));
  }),
);
