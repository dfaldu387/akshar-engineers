import { Router, type Request, type Response } from 'express';
import {
  PASSWORD_MIN_LENGTH,
  apiTokenSchema,
  companyDetailsSchema,
  dayEndSettingsSchema,
  type SystemInfo,
} from '@akshar/shared';
import { env } from '../../config/env.js';
import { currentCompany } from '../../database/db.js';
import { asyncRoute } from '../../utils/async.js';
import { sendOk } from '../../utils/response.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { imageUpload } from '../../utils/images.js';
import { uuidParam } from '../../utils/query.js';
import { dayEndService } from '../day-end/day-end.service.js';
import { subscriptionsService } from '../master/subscriptions.service.js';
import { tokensService } from '../mcp/tokens.service.js';
import { companySettingsService } from './company.service.js';

export const settingsRouter = Router();
settingsRouter.use(asyncRoute(authenticate));

/**
 * @openapi
 * /settings/system:
 *   get:
 *     tags: [Settings]
 *     summary: Read-only system information and the active security policy
 *     responses:
 *       200: { description: System info, content: { application/json: { schema: { $ref: '#/components/schemas/SystemInfo' } } } }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
settingsRouter.get(
  '/system',
  requirePermission('settings.view'),
  asyncRoute(async (_req: Request, res: Response) => {
    const info: SystemInfo = {
      appName: currentCompany().name,
      environment: env.NODE_ENV,
      apiVersion: 'v1',
      security: {
        accessTokenTtl: '15m',
        refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
        maxFailedLoginAttempts: env.LOGIN_MAX_FAILED_ATTEMPTS,
        lockoutMinutes: env.LOGIN_LOCKOUT_MINUTES,
        passwordMinLength: PASSWORD_MIN_LENGTH,
      },
    };
    sendOk(res, info);
  }),
);

/**
 * @openapi
 * /settings/subscription:
 *   get:
 *     tags: [Settings]
 *     summary: Plan, renewal date, users and payments of this company. Open even when the subscription has ended.
 *     responses:
 *       200: { description: Subscription overview }
 *       403: { $ref: '#/components/responses/Forbidden' }
 */
settingsRouter.get(
  '/subscription',
  requirePermission('subscription.view'),
  asyncRoute(async (_req: Request, res: Response) =>
    sendOk(res, await subscriptionsService.overview(currentCompany())),
  ),
);

/**
 * @openapi
 * /settings/company:
 *   put:
 *     tags: [Settings]
 *     summary: Change the company's own details, as printed on its documents. The state is fixed.
 *     responses:
 *       200: { description: Company profile }
 *       403: { $ref: '#/components/responses/Forbidden' }
 * /settings/company/logo:
 *   post:
 *     tags: [Settings]
 *     summary: Upload or replace the company logo (PNG, JPEG or WebP, max 2 MB)
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               logo: { type: string, format: binary }
 *     responses:
 *       200: { description: Company profile }
 *       413: { $ref: '#/components/responses/PayloadTooLarge' }
 *       415: { $ref: '#/components/responses/UnsupportedMedia' }
 *   delete:
 *     tags: [Settings]
 *     summary: Remove the logo. The company name is printed instead.
 *     responses:
 *       200: { description: Company profile }
 */
settingsRouter.put(
  '/company',
  requirePermission('settings.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await companySettingsService.update(parse(companyDetailsSchema, req.body), req)),
  ),
);
settingsRouter.post(
  '/company/logo',
  requirePermission('settings.edit'),
  imageUpload('logo'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await companySettingsService.setLogo(req.file, req))),
);
settingsRouter.delete(
  '/company/logo',
  requirePermission('settings.edit'),
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await companySettingsService.removeLogo(req))),
);

/**
 * @openapi
 * /settings/day-end:
 *   get:
 *     tags: [Settings]
 *     summary: When the day-end report goes to its chat channel, and when it last did
 *     responses:
 *       200: { description: Settings }
 *   put:
 *     tags: [Settings]
 *     summary: Switch the day-end report on or off, or change its time
 *     responses:
 *       200: { description: Settings }
 * /settings/day-end/send:
 *   post:
 *     tags: [Settings]
 *     summary: Send today's report now. The one of the evening still follows.
 *     responses:
 *       200: { description: The channel it was sent to }
 * /settings/ai-access:
 *   get:
 *     tags: [Settings]
 *     summary: Access keys for AI programs (MCP), without the keys themselves
 *     responses:
 *       200: { description: Keys }
 *   post:
 *     tags: [Settings]
 *     summary: Make a key. It reads what the person who makes it may see. The answer is the only place it is shown.
 *     responses:
 *       201: { description: The key }
 * /settings/ai-access/{id}:
 *   delete:
 *     tags: [Settings]
 *     summary: Remove a key, which stops it at once
 *     responses:
 *       200: { description: Removed }
 */
settingsRouter.get(
  '/day-end',
  requirePermission('settings.view'),
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await dayEndService.get())),
);
settingsRouter.put(
  '/day-end',
  requirePermission('settings.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await dayEndService.save(parse(dayEndSettingsSchema, req.body), req)),
  ),
);
settingsRouter.post(
  '/day-end/send',
  requirePermission('settings.edit', 'reports.view'),
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await dayEndService.sendNow())),
);
settingsRouter.get(
  '/ai-access',
  requirePermission('settings.edit'),
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, await tokensService.list())),
);
settingsRouter.post(
  '/ai-access',
  requirePermission('settings.edit'),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await tokensService.create(parse(apiTokenSchema, req.body), req), 201),
  ),
);
settingsRouter.delete(
  '/ai-access/:id',
  requirePermission('settings.edit'),
  asyncRoute(async (req: Request, res: Response) => {
    await tokensService.revoke(uuidParam(req), req);
    sendOk(res, { ok: true });
  }),
);
