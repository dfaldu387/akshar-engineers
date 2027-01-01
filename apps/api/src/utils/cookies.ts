import type { CookieOptions, Response } from 'express';
import { randomToken } from './crypto.js';
import { env } from '../config/env.js';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
export const CSRF_COOKIE = 'csrf_token';
export const CSRF_HEADER = 'x-csrf-token';

export const MASTER_COOKIE = 'master_session';
export const MASTER_CSRF_COOKIE = 'master_csrf_token';
const MASTER_COOKIE_PATH = '/api/v1/master';

/** The refresh cookie is only sent to the auth routes that need it. */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

/** The key of a connected television, sent to its own routes only. */
export const TV_COOKIE = 'tv_key';
const TV_COOKIE_PATH = '/api/v1/tv';

const base: CookieOptions = {
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
};

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...base,
    httpOnly: true,
    path: '/',
    maxAge: 15 * 60 * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...base,
    httpOnly: true,
    path: REFRESH_COOKIE_PATH,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
  // Double-submit CSRF token: readable by the SPA, echoed back in a header.
  res.cookie(CSRF_COOKIE, randomToken(32), {
    ...base,
    httpOnly: false,
    path: '/',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { ...base, httpOnly: true, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...base, httpOnly: true, path: REFRESH_COOKIE_PATH });
  res.clearCookie(CSRF_COOKIE, { ...base, httpOnly: false, path: '/' });
}

export function setMasterCookies(res: Response, token: string, maxAge: number): void {
  res.cookie(MASTER_COOKIE, token, { ...base, httpOnly: true, path: MASTER_COOKIE_PATH, maxAge });
  res.cookie(MASTER_CSRF_COOKIE, randomToken(32), { ...base, httpOnly: false, path: '/', maxAge });
}

export function clearMasterCookies(res: Response): void {
  res.clearCookie(MASTER_COOKIE, { ...base, httpOnly: true, path: MASTER_COOKIE_PATH });
  res.clearCookie(MASTER_CSRF_COOKIE, { ...base, httpOnly: false, path: '/' });
}

/** Browsers keep a cookie for 400 days at most. It is set again while the screen is in use. */
export function setTvCookie(res: Response, key: string): void {
  res.cookie(TV_COOKIE, key, { ...base, httpOnly: true, path: TV_COOKIE_PATH, maxAge: 400 * 86_400_000 });
}
