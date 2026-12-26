import { Router, type Request, type Response } from 'express';
import {
  billingContactSchema,
  changePasswordSchema,
  companyAccessSchema,
  companyCreateSchema,
  companyOwnerSchema,
  companyUpdateSchema,
  invoiceSettingsSchema,
  loginSchema,
  ownerPasswordSchema,
  ownerStatusSchema,
  paymentSchema,
  planSchema,
  recordCancelSchema,
  subscriptionChangeSchema,
  type MasterAdmin,
} from '@akshar/shared';
import { loginRateLimit } from '../../middleware/rate-limit.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { companiesService } from './companies.service.js';
import { authenticateMaster, changeMasterPassword, masterLogin, masterLogout } from './master.auth.js';
import {
  billingContactService,
  invoiceSettingsService,
  plansService,
  subscriptionsService,
} from './subscriptions.service.js';

/**
 * The master admin panel: companies, plans and subscriptions. It has its own accounts and session.
 *
 * @openapi
 * /master/login:
 *   post:
 *     tags: [Master admin]
 *     summary: Sign in to the master admin panel. ERP accounts are not accepted.
 *     security: []
 *     responses:
 *       200: { description: Signed in }
 * /master/companies:
 *   get:
 *     tags: [Master admin]
 *     summary: Every company with its plan, subscription status and users
 *     responses:
 *       200: { description: Companies }
 *   post:
 *     tags: [Master admin]
 *     summary: Create a company with its own data area, default roles and first owner
 *     responses:
 *       201: { description: Company }
 * /master/companies/{id}/payments:
 *   post:
 *     tags: [Master admin]
 *     summary: Record a payment received by hand and extend the subscription
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       201: { description: Company }
 * /master/companies/{id}/records/{recordId}/invoice:
 *   post:
 *     tags: [Master admin]
 *     summary: Create the invoice for a payment that has none. New payments get theirs automatically.
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *       - { name: recordId, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       201: { description: Company }
 *       409: { description: The payment is cancelled or already invoiced, or the business details are missing }
 * /master/invoice-settings:
 *   put:
 *     tags: [Master admin]
 *     summary: The provider's business name, address and GST details, printed on subscription invoices
 *     responses:
 *       200: { description: Business details }
 * /master/companies/{id}/subscription:
 *   post:
 *     tags: [Master admin]
 *     summary: Change the plan or end date without a payment (trial, extension, correction)
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       201: { description: Company }
 * /master/companies/{id}/access:
 *   post:
 *     tags: [Master admin]
 *     summary: Stop or restore access for the whole company
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Company }
 */
export const masterRouter = Router();

masterRouter.post(
  '/login',
  loginRateLimit,
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await masterLogin(parse(loginSchema, req.body), req, res)),
  ),
);
masterRouter.use(asyncRoute(authenticateMaster));

masterRouter.get('/me', (req, res) => {
  const { id, email, fullName } = req.master!;
  sendOk<MasterAdmin>(res, { id, email, fullName });
});
masterRouter.post(
  '/logout',
  asyncRoute(async (req: Request, res: Response) => {
    await masterLogout(req, res);
    sendOk(res, { loggedOut: true });
  }),
);
masterRouter.post(
  '/password',
  asyncRoute(async (req: Request, res: Response) => {
    await changeMasterPassword(parse(changePasswordSchema, req.body), req);
    sendOk(res, { changed: true });
  }),
);

masterRouter.get(
  '/plans',
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await plansService.list())),
);
masterRouter.post(
  '/plans',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await plansService.save(null, parse(planSchema, req.body), req), 201),
  ),
);
masterRouter.put(
  '/plans/:id',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await plansService.save(uuidParam(req), parse(planSchema, req.body), req)),
  ),
);

masterRouter.get(
  '/billing-contact',
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await billingContactService.get())),
);
masterRouter.put(
  '/billing-contact',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await billingContactService.save(parse(billingContactSchema, req.body), req)),
  ),
);

masterRouter.get(
  '/invoice-settings',
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await invoiceSettingsService.get())),
);
masterRouter.put(
  '/invoice-settings',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await invoiceSettingsService.save(parse(invoiceSettingsSchema, req.body), req)),
  ),
);

masterRouter.get(
  '/companies',
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await companiesService.list())),
);
masterRouter.post(
  '/companies',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await companiesService.create(parse(companyCreateSchema, req.body), req), 201),
  ),
);
masterRouter.get(
  '/companies/:id',
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await companiesService.get(uuidParam(req)))),
);
masterRouter.put(
  '/companies/:id',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await companiesService.update(uuidParam(req), parse(companyUpdateSchema, req.body), req)),
  ),
);

/** Actions on a company answer with the company as it is afterwards. */
const action = (status: number, run: (id: string, req: Request) => Promise<void>) =>
  asyncRoute(async (req: Request, res: Response) => {
    const id = uuidParam(req);
    await run(id, req);
    sendOk(res, await companiesService.get(id), status);
  });

masterRouter.post(
  '/companies/:id/access',
  action(200, (id, req) => companiesService.setAccess(id, parse(companyAccessSchema, req.body), req)),
);
masterRouter.post(
  '/companies/:id/payments',
  action(201, (id, req) => subscriptionsService.addPayment(id, parse(paymentSchema, req.body), req)),
);
masterRouter.post(
  '/companies/:id/subscription',
  action(201, (id, req) => subscriptionsService.change(id, parse(subscriptionChangeSchema, req.body), req)),
);
masterRouter.post(
  '/companies/:id/records/:recordId/cancel',
  action(200, (id, req) => {
    const { reason } = parse(recordCancelSchema, req.body);
    return subscriptionsService.cancelRecord(id, uuidParam(req, 'recordId'), reason, req);
  }),
);
masterRouter.post(
  '/companies/:id/records/:recordId/invoice',
  action(201, (id, req) => subscriptionsService.createInvoice(id, uuidParam(req, 'recordId'), req)),
);
masterRouter.post(
  '/companies/:id/owners',
  action(201, (id, req) => companiesService.addOwner(id, parse(companyOwnerSchema, req.body), req)),
);
masterRouter.post(
  '/companies/:id/owners/:ownerId/status',
  action(200, (id, req) => {
    const { status } = parse(ownerStatusSchema, req.body);
    return companiesService.setOwnerStatus(id, uuidParam(req, 'ownerId'), status, req);
  }),
);
masterRouter.post(
  '/companies/:id/owners/:ownerId/password',
  action(200, (id, req) => {
    const { password } = parse(ownerPasswordSchema, req.body);
    return companiesService.setOwnerPassword(id, uuidParam(req, 'ownerId'), password, req);
  }),
);
