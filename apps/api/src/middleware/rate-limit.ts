import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { ACCESS_COOKIE } from '../utils/cookies.js';
import { errors } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/jwt.js';

const handler = (_req: unknown, _res: unknown, next: (err: unknown) => void) => next(errors.rateLimited());

// The test suite runs many logins from one IP; limits are enforced in every other environment.
const skip = () => env.NODE_ENV === 'test';

/** A signed-in person counts for themselves, because a whole office often shares one address. Others count by address. */
export function limitKey(req: Request): string {
  const token: unknown = req.cookies?.[ACCESS_COOKIE];
  const claims = typeof token === 'string' ? verifyAccessToken(token) : null;
  return claims ? `user:${claims.sub}` : `ip:${ipKeyGenerator(req.ip ?? '')}`;
}

/** Ceiling for the whole API. The chat has its own, because it makes more requests. */
export const apiRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: limitKey,
  handler,
  skip: (req) => skip() || req.path.startsWith('/v1/chat/'),
});

/** A busy conversation makes many small requests. Runs after sign-in. */
export const chatRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req as Request).auth!.adminId,
  handler,
  skip,
});

/** An AI program may ask many questions in a row, but not without end. Runs after its key was accepted. */
export const tokenRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req as Request).auth!.sessionId,
  handler,
  skip,
});

/** Brute-force protection for login: failed attempts per address, on top of the per-account lockout. */
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
  skip,
});

/** New codes for televisions. One that waits to be connected asks for a code every ten minutes. */
export const tvPairRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
  skip,
});

/** Password reset requests are expensive to abuse (they send email). */
export const passwordResetRateLimit = rateLimit({
  windowMs: 60 * 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler,
  skip,
});
