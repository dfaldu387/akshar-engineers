import { Router, type Request, type Response } from 'express';
import { PASSWORD_MIN_LENGTH, companyDetailsSchema, type SystemInfo } from '@akshar/shared';
import { env } from '../../config/env.js';
import { currentCompany } from '../../database/db.js';
import { asyncRoute } from '../../utils/async.js';
import { sendOk } from '../../utils/response.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { parse } from '../../middleware/validate.js';
import { imageUpload } from '../../utils/images.js';
import { subscriptionsService } from '../master/subscriptions.service.js';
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
