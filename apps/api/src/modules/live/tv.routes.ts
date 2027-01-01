import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { tvClaimSchema } from '@akshar/shared';
import { tvPairRateLimit } from '../../middleware/rate-limit.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { sendOk } from '../../utils/response.js';
import { tvService } from './tv.service.js';

/**
 * @openapi
 * /tv/pair:
 *   post:
 *     tags: [TV]
 *     summary: A code for a television to show. Someone types it on the live dashboard to connect the screen.
 *     security: []
 *     responses:
 *       201: { description: The code, and a secret for /tv/claim }
 * /tv/claim:
 *   post:
 *     tags: [TV]
 *     summary: Whether the television has been connected. Once it has, the answer sets its cookie.
 *     security: []
 *     responses:
 *       200: { description: waiting, connected or expired }
 * /tv/live:
 *   get:
 *     tags: [TV]
 *     summary: Today at the company, for a connected television. Read only and without prices.
 *     responses:
 *       200: { description: The day }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 * /tv/jobs/{id}:
 *   get:
 *     tags: [TV]
 *     summary: One job with its route and history, for a connected television. Read only and without prices.
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: The job }
 *       401: { $ref: '#/components/responses/Unauthorized' }
 */
export const tvRouter = Router();
tvRouter.post(
  '/pair',
  tvPairRateLimit,
  asyncRoute(async (_req: Request, res: Response) => sendOk(res, tvService.pair(), 201)),
);
tvRouter.post(
  '/claim',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, tvService.claim(parse(tvClaimSchema, req.body).secret, res)),
  ),
);
tvRouter.get(
  '/live',
  asyncRoute(async (req: Request, res: Response) => sendOk(res, await tvService.live(req, res))),
);
tvRouter.get(
  '/jobs/:id',
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await tvService.job(parse(z.uuid('Invalid id'), req.params.id), req, res)),
  ),
);
