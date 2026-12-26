import type { NextFunction, Request, Response } from 'express';
import {
  ACCESS_COOKIE,
  CSRF_COOKIE,
  CSRF_HEADER,
  MASTER_COOKIE,
  MASTER_CSRF_COOKIE,
  REFRESH_COOKIE,
} from '../utils/cookies.js';
import { errors } from '../utils/errors.js';
import { safeEqual } from '../utils/crypto.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Routes that are called before any cookie exists or that carry their own
 * proof (a single-use token in the body) and therefore need no CSRF check.
 */
// Paths are relative to the /api/v1 mount point.
const EXEMPT_PATHS = new Set(['/auth/login', '/auth/forgot-password', '/auth/reset-password', '/master/login']);

/**
 * Double-submit cookie CSRF protection. Enforced for any state-changing request
 * that carries ambient credentials (auth cookies). The header must match the
 * CSRF cookie. SameSite=Strict cookies are an additional layer, not a replacement.
 * The master admin panel has its own session and its own token.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method) || EXEMPT_PATHS.has(req.path)) return next();

  const isMaster = req.path.startsWith('/master/');
  const credentials = isMaster ? [MASTER_COOKIE] : [ACCESS_COOKIE, REFRESH_COOKIE];
  if (!credentials.some((name) => req.cookies?.[name])) return next();

  const cookieToken = req.cookies?.[isMaster ? MASTER_CSRF_COOKIE : CSRF_COOKIE];
  const headerToken = req.get(CSRF_HEADER);
  if (typeof cookieToken !== 'string' || typeof headerToken !== 'string') throw errors.csrf();
  if (!safeEqual(cookieToken, headerToken)) throw errors.csrf();
  next();
}
