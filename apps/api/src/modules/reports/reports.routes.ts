import { Router, type Request, type Response } from 'express';
import { reportQuerySchema } from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { sendOk } from '../../utils/response.js';
import { reportsService } from './reports.service.js';

export const reportsRouter = Router();
reportsRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /reports/{report}:
 *   get:
 *     tags: [Reports]
 *     summary: Company registers for a period of up to one year
 *     description: Needs reports.view and the view permission of the module the figures come from.
 *     parameters:
 *       - { name: report, in: path, required: true, schema: { type: string, enum: [sales, invoices, purchase, issues, production, rejections] } }
 *       - { name: from, in: query, required: true, schema: { type: string, format: date } }
 *       - { name: to, in: query, required: true, schema: { type: string, format: date } }
 *       - { name: pendingOnly, in: query, description: Sales only, schema: { type: boolean } }
 *     responses:
 *       200: { description: Report rows }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
export const REPORT_SOURCES = {
  sales: 'sales.view',
  invoices: 'invoices.view',
  purchase: 'purchase.view',
  issues: 'stock.view',
  production: 'production.view',
  rejections: 'planning.view',
} as const;
for (const report of Object.keys(REPORT_SOURCES) as Array<keyof typeof REPORT_SOURCES>) {
  reportsRouter.get(
    `/${report}`,
    requirePermission('reports.view', REPORT_SOURCES[report]),
    asyncRoute(async (req: Request, res: Response) =>
      sendOk<unknown>(res, await reportsService[report](parse(reportQuerySchema, req.query))),
    ),
  );
}
