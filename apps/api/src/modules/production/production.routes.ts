import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { machinePlanSchema, machineSchema, productionLogSchema, reportQuerySchema } from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { productionService } from './production.service.js';

export const productionRouter = Router();
productionRouter.use(asyncRoute(authenticate));

const optionalMachine = z.object({ machineId: z.uuid().optional() });

/**
 * @openapi
 * /production/options:
 *   get:
 *     tags: [Production]
 *     summary: Machines, open work orders and recent operators for the entry forms
 *     responses:
 *       200: { description: Options }
 * /production/machines:
 *   post:
 *     tags: [Production]
 *     summary: Add a machine (PUT /production/machines/{id} edits one)
 *     responses:
 *       201: { description: Machine }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
productionRouter.get(
  '/options',
  requirePermission('production.view'),
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await productionService.options())),
);
productionRouter.post(
  '/machines',
  requirePermission('production.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await productionService.saveMachine(null, parse(machineSchema, req.body), req), 201),
  ),
);
productionRouter.put(
  '/machines/:id',
  requirePermission('production.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await productionService.saveMachine(uuidParam(req), parse(machineSchema, req.body), req)),
  ),
);

/**
 * @openapi
 * /production/logs:
 *   get:
 *     tags: [Production]
 *     summary: Daily production log between two dates, optionally for one machine
 *     parameters:
 *       - { name: from, in: query, required: true, schema: { type: string, format: date } }
 *       - { name: to, in: query, required: true, schema: { type: string, format: date } }
 *       - { name: machineId, in: query, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Log entries }
 *   post:
 *     tags: [Production]
 *     summary: Add a log entry (PUT and DELETE /production/logs/{id} correct or remove one)
 *     responses:
 *       201: { description: Log entry }
 */
productionRouter.get(
  '/logs',
  requirePermission('production.view'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(
      res,
      await productionService.logs({ ...parse(reportQuerySchema, req.query), ...parse(optionalMachine, req.query) }),
    ),
  ),
);
productionRouter.post(
  '/logs',
  requirePermission('production.record'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await productionService.saveLog(null, parse(productionLogSchema, req.body), req), 201),
  ),
);
productionRouter.put(
  '/logs/:id',
  requirePermission('production.record'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await productionService.saveLog(uuidParam(req), parse(productionLogSchema, req.body), req)),
  ),
);
productionRouter.delete(
  '/logs/:id',
  requirePermission('production.edit'),
  asyncRoute(async (req: Request, res: Response) => {
    await productionService.deleteLog(uuidParam(req), req);
    sendOk(res, { deleted: true });
  }),
);

/**
 * @openapi
 * /production/plan:
 *   get:
 *     tags: [Production]
 *     summary: Jobs planned on each machine with expected end times, clashes and late jobs
 *     parameters:
 *       - { name: includeDone, in: query, schema: { type: boolean, default: false } }
 *     responses:
 *       200: { description: Planned jobs }
 *   post:
 *     tags: [Production]
 *     summary: Plan a job on a machine (PUT and DELETE /production/plan/{id} change or remove one)
 *     responses:
 *       201: { description: Planned job }
 */
productionRouter.get(
  '/plan',
  requirePermission('production.view'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await productionService.plan(req.query.includeDone === 'true')),
  ),
);
productionRouter.post(
  '/plan',
  requirePermission('production.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await productionService.savePlan(null, parse(machinePlanSchema, req.body), req), 201),
  ),
);
productionRouter.put(
  '/plan/:id',
  requirePermission('production.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await productionService.savePlan(uuidParam(req), parse(machinePlanSchema, req.body), req)),
  ),
);
productionRouter.delete(
  '/plan/:id',
  requirePermission('production.edit'),
  asyncRoute(async (req: Request, res: Response) => {
    await productionService.deletePlan(uuidParam(req), req);
    sendOk(res, { deleted: true });
  }),
);
