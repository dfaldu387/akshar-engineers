import { describe, expect, it } from 'vitest';
import type { Request } from 'express';
import request from 'supertest';
import { passwordSchema, loginSchema, roleListQuerySchema, userCreateSchema } from '@akshar/shared';
import { limitKey } from '../middleware/rate-limit.js';
import { app } from '../test/helpers.js';
import { redact } from './audit.js';
import { detectImageType } from './images.js';
import { hashPassword, randomToken, sha256, verifyPassword } from './crypto.js';
import { isUniqueViolation } from './db-errors.js';
import { AppError, errors } from './errors.js';
import { signAccessToken } from './jwt.js';

describe('audit redaction', () => {
  it('removes credential-like keys at any depth and keeps safe values', () => {
    const out = redact({
      email: 'a@b.c',
      password: 'hunter2',
      nested: { refreshToken: 'abc', ok: 1, list: [{ passwordHash: 'x', name: 'n' }] },
      cookie: 'session=1',
    }) as Record<string, unknown>;
    expect(out.email).toBe('a@b.c');
    expect(out.password).toBe('[REDACTED]');
    expect(out.cookie).toBe('[REDACTED]');
    expect((out.nested as Record<string, unknown>).refreshToken).toBe('[REDACTED]');
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
    const list = (out.nested as { list: Array<Record<string, unknown>> }).list;
    expect(list[0]).toEqual({ passwordHash: '[REDACTED]', name: 'n' });
  });
});

describe('image signature detection', () => {
  it('identifies PNG, JPEG and WebP by magic bytes', () => {
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))?.ext).toBe('png');
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg');
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')]);
    expect(detectImageType(webp)?.ext).toBe('webp');
  });

  it('returns null for anything else, including a renamed text file', () => {
    expect(detectImageType(Buffer.from('<?php echo 1; ?>'))).toBeNull();
    expect(detectImageType(Buffer.alloc(0))).toBeNull();
  });
});

describe('crypto helpers', () => {
  it('hashes passwords with bcrypt and verifies them, never storing plain text', async () => {
    const hash = await hashPassword('Correct-Horse-1!');
    expect(hash).not.toContain('Correct-Horse');
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword('Correct-Horse-1!', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('produces unique random tokens and deterministic digests', () => {
    expect(randomToken()).not.toBe(randomToken());
    expect(sha256('abc')).toBe(sha256('abc'));
    expect(sha256('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('shared validation schemas', () => {
  it('password policy requires length and all four character classes', () => {
    expect(passwordSchema.safeParse('Short1!').success).toBe(false);
    expect(passwordSchema.safeParse('alllowercase1!').success).toBe(false);
    expect(passwordSchema.safeParse('NoDigitsHere!!').success).toBe(false);
    expect(passwordSchema.safeParse('NoSymbolHere12').success).toBe(false);
    expect(passwordSchema.safeParse('Valid-Passw0rd').success).toBe(true);
  });

  it('login normalises the email to lowercase', () => {
    const parsed = loginSchema.parse({ email: '  Admin@Akshar.LOCAL ', password: 'x' });
    expect(parsed.email).toBe('admin@akshar.local');
  });

  it('list filters coerce query strings', () => {
    const q = roleListQuerySchema.parse({ isActive: 'false', page: '3' });
    expect(q.isActive).toBe(false);
    expect(q.page).toBe(3);
    expect(q.pageSize).toBe(10);
  });

  it('user creation defaults status and rejects non-UUID role ids', () => {
    const ok = userCreateSchema.safeParse({ fullName: 'Ana', email: 'ana@x.io', password: 'Valid-Passw0rd' });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.status).toBe('active');
    const bad = userCreateSchema.safeParse({
      fullName: 'Ana',
      email: 'ana@x.io',
      password: 'Valid-Passw0rd',
      roleIds: ['nope'],
    });
    expect(bad.success).toBe(false);
  });
});

describe('error model', () => {
  it('maps helpers to the documented status and code', () => {
    expect(errors.unauthenticated()).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(errors.forbidden()).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(errors.lastSuperAdmin()).toMatchObject({ status: 409, code: 'LAST_SUPER_ADMIN' });
    expect(errors.locked(15)).toMatchObject({ status: 423, code: 'ACCOUNT_LOCKED' });
    expect(new AppError(418, 'CONFLICT', 'x')).toBeInstanceOf(Error);
  });

  it('detects unique violations even when wrapped by the ORM', () => {
    expect(isUniqueViolation({ code: '23505' })).toBe(true);
    expect(isUniqueViolation({ message: 'wrapper', cause: { code: '23505' } })).toBe(true);
    expect(isUniqueViolation({ cause: { code: '23503' } })).toBe(false);
    expect(isUniqueViolation(new Error('boom'))).toBe(false);
  });
});

describe('HTTP edge behaviour', () => {
  it('unknown API routes return the standard 404 envelope without a stack trace', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(JSON.stringify(res.body)).not.toMatch(/at \w+ \(|\.ts:\d+/);
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('malformed JSON is a 400 without leaking parser internals', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('oversized JSON bodies are refused with 413', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(200_000) }));
    expect(res.status).toBe(413);
  });

  it('security headers are present on API responses', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('the OpenAPI document is served and documents the auth and RBAC routes', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toMatch(/^3\./);
    const paths = Object.keys(res.body.paths);
    expect(paths).toEqual(
      expect.arrayContaining([
        '/auth/login',
        '/profile',
        '/roles/{id}/permissions',
        '/users/{id}',
        '/dashboard/summary',
      ]),
    );
  });
});

describe('request limits', () => {
  it('count signed-in people for themselves and everybody else by address', () => {
    const from = (token?: string) => ({ ip: '10.0.0.5', cookies: token ? { access_token: token } : {} }) as Request;
    const token = (sub: string) => signAccessToken({ sub, sid: 's', cid: 'c' });
    expect(limitKey(from(token('one')))).not.toBe(limitKey(from(token('two'))));
    expect(limitKey(from(token('one')))).toBe('user:one');
    // A made-up token must not buy a fresh allowance.
    expect(limitKey(from('made-up'))).toBe('ip:10.0.0.5');
    expect(limitKey(from())).toBe('ip:10.0.0.5');
  });
});
