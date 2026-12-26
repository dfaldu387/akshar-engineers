import type { NextFunction, Request, Response } from 'express';
import type { PermissionKey } from '@akshar/shared';
import { errors } from '../utils/errors.js';

/**
 * Deny-by-default permission guard. Requires EVERY listed permission.
 * Must run after `authenticate`. Missing auth context is treated as anonymous.
 */
export function requirePermission(...required: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) throw errors.unauthenticated();
    const granted = req.auth.isSuperAdmin || required.every((p) => req.auth!.permissions.has(p));
    if (!granted) throw errors.forbidden(`Missing permission: ${required.join(', ')}`);
    next();
  };
}

/** Requires at least ONE of the listed permissions. */
export function requireAnyPermission(...accepted: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) throw errors.unauthenticated();
    if (!accepted.some((p) => actorHas(req, p))) throw errors.forbidden(`Missing one of: ${accepted.join(', ')}`);
    next();
  };
}

/** Returns true when the current actor holds the permission (used for fine-grained checks in services). */
export function actorHas(req: Request, permission: string): boolean {
  return Boolean(req.auth && (req.auth.isSuperAdmin || req.auth.permissions.has(permission)));
}
