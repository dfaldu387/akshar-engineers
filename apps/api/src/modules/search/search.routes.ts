import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/authenticate.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { sendOk } from '../../utils/response.js';
import { searchService } from './search.service.js';

export const searchRouter = Router();

const querySchema = z.object({ q: z.string().trim().min(2, 'Type at least 2 letters or digits').max(100) });

/**
 * @openapi
 * /search:
 *   get:
 *     tags: [Search]
 *     summary: Looks through every kind of record the reader may see
 *     parameters:
 *       - { name: q, in: query, required: true, schema: { type: string, minLength: 2, maxLength: 100 } }
 *     responses:
 *       200: { description: The first matches of each kind, with the number of all matches }
 */
searchRouter.get(
  '/',
  asyncRoute(authenticate),
  asyncRoute(async (req: Request, res: Response) =>
    sendOk(res, await searchService.find(parse(querySchema, req.query).q, req)),
  ),
);
