import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { KPI_PERIODS, liveQuerySchema, pageQuerySchema, tvConnectSchema } from '@akshar/shared';
import { asyncRoute } from '../../utils/async.js';
import { sendOk } from '../../utils/response.js';
import { parse } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/authenticate.js';
import { actorHas, requirePermission } from '../../middleware/authorize.js';
import { dashboardService } from './dashboard.service.js';
import { liveService } from '../live/live.service.js';
import { tvService } from '../live/tv.service.js';
import { uuidParam } from '../../utils/query.js';
import { kpisService } from './kpis.service.js';

export const dashboardRouter = Router();
dashboardRouter.use(asyncRoute(authenticate));

const rangeSchema = z.enum(['7d', '30d', '90d']).default('30d');

/**
 * @openapi
 * /dashboard/summary:
 *   get:
 *     tags: [Dashboard]
 *     summary: Live statistics computed from the database
 *     parameters:
 *       - { name: range, in: query, schema: { type: string, enum: [7d, 30d, 90d], default: 30d } }
 *     responses:
 *       200: { description: Summary, content: { application/json: { schema: { $ref: '#/components/schemas/DashboardSummary' } } } }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
dashboardRouter.get(
  '/summary',
  requirePermission('dashboard.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const range = parse(rangeSchema, req.query.range);
    sendOk(res, await dashboardService.summary(range));
  }),
);

/**
 * @openapi
 * /dashboard/kpis:
 *   get:
 *     tags: [Dashboard]
 *     summary: Business figures of a period against the one before. Parts the reader may not see are null.
 *     parameters:
 *       - { name: period, in: query, schema: { type: string, enum: [month, quarter, half, year], default: quarter } }
 *     responses:
 *       200: { description: Figures }
 */
dashboardRouter.get(
  '/kpis',
  requirePermission('dashboard.view'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await kpisService.get(parse(z.enum(KPI_PERIODS).default('quarter'), req.query.period), req)),
  ),
);

/**
 * @openapi
 * /dashboard/live:
 *   get:
 *     tags: [Dashboard]
 *     summary: One day at the company, without prices. Parts the reader may not see are null.
 *     parameters:
 *       - { name: day, in: query, schema: { type: string, format: date }, description: Today when left out }
 *     responses:
 *       200: { description: The day }
 * /dashboard/screens:
 *   get:
 *     tags: [Dashboard]
 *     summary: Televisions connected to the live dashboard
 *     responses:
 *       200: { description: Screens }
 *   post:
 *     tags: [Dashboard]
 *     summary: Connect the television that shows this code (DELETE /dashboard/screens/{id} disconnects it)
 *     responses:
 *       201: { description: Connected }
 */
dashboardRouter.get(
  '/live',
  requirePermission('reports.view'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await liveService.get((p) => actorHas(req, p), parse(liveQuerySchema, req.query).day)),
  ),
);
const mayConnect = requirePermission('reports.view', 'settings.edit');
dashboardRouter.get(
  '/screens',
  mayConnect,
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await tvService.list())),
);
dashboardRouter.post(
  '/screens',
  mayConnect,
  asyncRoute(async (req: Request, res: Response) => {
    await tvService.connect(parse(tvConnectSchema, req.body), req);
    sendOk(res, { ok: true }, 201);
  }),
);
dashboardRouter.delete(
  '/screens/:id',
  mayConnect,
  asyncRoute(async (req: Request, res: Response) => {
    await tvService.remove(uuidParam(req), req);
    sendOk(res, { ok: true });
  }),
);

/**
 * @openapi
 * /dashboard/activity:
 *   get:
 *     tags: [Dashboard]
 *     summary: Recent audit activity across all admins
 *     parameters:
 *       - { name: range, in: query, schema: { type: string, enum: [7d, 30d, 90d], default: 30d } }
 *       - { name: page, in: query, schema: { type: integer, default: 1 } }
 *       - { name: pageSize, in: query, schema: { type: integer, default: 10, maximum: 100 } }
 *     responses:
 *       200: { description: Paginated activity }
 */
dashboardRouter.get(
  '/activity',
  requirePermission('dashboard.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const q = parse(pageQuerySchema.extend({ range: rangeSchema }), req.query);
    const result = await dashboardService.activity(q);
    sendOk(res, result.items, 200, result.meta);
  }),
);

/**
 * @openapi
 * /dashboard/login-history:
 *   get:
 *     tags: [Dashboard]
 *     summary: Recent sign-in attempts across all admins
 *     parameters:
 *       - { name: range, in: query, schema: { type: string, enum: [7d, 30d, 90d], default: 30d } }
 *       - { name: outcome, in: query, schema: { type: string, enum: [success, failed] } }
 *       - { name: page, in: query, schema: { type: integer, default: 1 } }
 *       - { name: pageSize, in: query, schema: { type: integer, default: 10, maximum: 100 } }
 *     responses:
 *       200: { description: Paginated login history }
 */
dashboardRouter.get(
  '/login-history',
  requirePermission('dashboard.view'),
  asyncRoute(async (req: Request, res: Response) => {
    const q = parse(
      pageQuerySchema.extend({
        range: rangeSchema,
        outcome: z.enum(['success', 'failed']).optional(),
      }),
      req.query,
    );
    const result = await dashboardService.loginHistory(q);
    sendOk(res, result.items, 200, result.meta);
  }),
);
