import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const ISSUER = 'akshar-admin-api';
const AUDIENCE = 'akshar-admin-web';

export interface AccessTokenClaims {
  sub: string; // admin id
  cid: string; // company id
  sid: string; // session id – lets us revoke a single session immediately
}

export function signAccessToken(claims: AccessTokenClaims): string {
  return jwt.sign(claims, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    issuer: ISSUER,
    audience: AUDIENCE,
  });
}

/** Returns the claims, or null when the token is missing, malformed, forged or expired. */
export function verifyAccessToken(token: string): AccessTokenClaims | null {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
    if (typeof payload !== 'object') return null;
    const { sub, sid, cid } = payload as Record<string, unknown>;
    if (typeof sub !== 'string' || typeof sid !== 'string' || typeof cid !== 'string') return null;
    return { sub, sid, cid };
  } catch {
    return null;
  }
}
