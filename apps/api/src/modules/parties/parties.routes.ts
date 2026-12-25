import { Router, type Request, type Response } from 'express';
import { customerSchema, partyListQuerySchema, supplierSchema } from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { partiesService, type PartyKind } from './parties.service.js';

/**
 * @openapi
 * /customers:
 *   get:
 *     tags: [Sales]
 *     summary: Customer list (GET /customers/options returns every active one)
 *     responses:
 *       200: { description: Paginated customers }
 *   post:
 *     tags: [Sales]
 *     summary: Add a customer (PUT /customers/{id} edits one)
 *     responses:
 *       201: { description: Customer }
 *       409: { $ref: '#/components/responses/Conflict' }
 * /suppliers:
 *   get:
 *     tags: [Purchase]
 *     summary: Supplier list (GET /suppliers/options returns every active one)
 *     responses:
 *       200: { description: Paginated suppliers }
 *   post:
 *     tags: [Purchase]
 *     summary: Add a supplier (PUT /suppliers/{id} edits one)
 *     responses:
 *       201: { description: Supplier }
 *       409: { $ref: '#/components/responses/Conflict' }
 */
function partyRouter(kind: PartyKind, module: 'sales' | 'purchase'): Router {
  const router = Router();
  const schema = kind === 'customer' ? customerSchema : supplierSchema;
  router.use(asyncRoute(authenticate));
  router.get(
    '/',
    requirePermission(`${module}.view`),
    asyncRoute(async (req: Request, res: Response) => {
      const { items, meta } = await partiesService.list(kind, parse(partyListQuerySchema, req.query));
      sendOk(res, items, 200, meta);
    }),
  );
  router.get(
    '/options',
    requirePermission(`${module}.view`),
    asyncRoute(async (_req: Request, res: Response) => sendOk(res, await partiesService.options(kind))),
  );
  router.post(
    '/',
    requirePermission(`${module}.create`),
    asyncRoute(async (req: Request, res: Response) =>
      sendOk(res, await partiesService.save(kind, null, parse(schema, req.body), req), 201),
    ),
  );
  router.put(
    '/:id',
    requirePermission(`${module}.edit`),
    asyncRoute(async (req: Request, res: Response) =>
      sendOk(res, await partiesService.save(kind, uuidParam(req), parse(schema, req.body), req)),
    ),
  );
  return router;
}

export const customersRouter = partyRouter('customer', 'sales');
export const suppliersRouter = partyRouter('supplier', 'purchase');
