import { z } from 'zod';

/**
 * Environment is validated once at boot. The process refuses to start with
 * missing or weak secrets, so misconfiguration fails loudly instead of silently.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PUBLIC_URL: z.url().default('http://localhost:4000'),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(10, 'DATABASE_URL is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  LOGIN_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  COOKIE_DOMAIN: z.string().optional().default(''),
  /**
   * Set to `loopback` when a web server on the same machine passes requests on to the API. Its X-Forwarded-For
   * header is then believed; without this everybody appears to come from that machine.
   */
  TRUST_PROXY: z.enum(['false', 'loopback']).default('false'),
  UPLOAD_DIR: z.string().default('./uploads'),
  MAX_AVATAR_BYTES: z.coerce.number().int().min(10_000).max(10_000_000).default(2_097_152),
  /** Largest file in the team chat. A web server in front of the API must allow this much too. */
  MAX_CHAT_FILE_BYTES: z.coerce.number().int().min(10_000).max(100_000_000).default(26_214_400),
  /**
   * For huddles between different networks, comma separated: `stun:host:port` lets a browser find its own public
   * address, `turn:host:port` passes sound and pictures on when two browsers cannot reach each other.
   * Inside one office network neither is needed.
   */
  HUDDLE_STUN_URLS: z.string().default(''),
  HUDDLE_TURN_URLS: z.string().default(''),
  /** The `static-auth-secret` of the TURN server (coturn). */
  HUDDLE_TURN_SECRET: z.string().default(''),
  /**
   * An incoming webhook of Slack. Its channel is told whenever someone signs in to the ERP or the master panel.
   * Keep it secret: whoever has the address can post in the channel. Empty sends nothing.
   */
  SLACK_LOGIN_WEBHOOK_URL: z
    .string()
    .trim()
    .refine((v) => !v || v.startsWith('https://hooks.slack.com/'), 'Must begin with https://hooks.slack.com/')
    .default(''),
  APP_NAME: z.string().default('Akshar Engineers'),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    if (env.JWT_ACCESS_SECRET.includes('replace-with')) {
      throw new Error('JWT_ACCESS_SECRET still contains the placeholder value');
    }
    if (!env.COOKIE_SECURE) {
      throw new Error('COOKIE_SECURE must be true in production');
    }
  }
  return env;
}

export const env: Env = loadEnv();
