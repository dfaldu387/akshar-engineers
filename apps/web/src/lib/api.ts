import type { ApiFailure, ErrorCode, FieldIssue, PaginationMeta } from '@akshar/shared';

export const API_BASE = '/api/v1';

/** Fired on window when the session cannot be renewed; the auth provider listens for it. */
/** Announces that the reader is about to sign out, while requests still work. */
export const SIGNING_OUT_EVENT = 'akshar:signing-out';
export const SESSION_EXPIRED_EVENT = 'akshar:session-expired';

/** Fired when the API answers that the subscription of the company has ended. */
export const SUBSCRIPTION_ENDED_EVENT = 'akshar:subscription-ended';
/** Fired when the session of the master admin panel is over. It is separate from the ERP session. */
export const MASTER_SESSION_EXPIRED_EVENT = 'akshar:master-session-expired';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR';
  readonly details?: FieldIssue[];
  readonly requestId?: string;

  constructor(
    status: number,
    code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    details?: FieldIssue[],
    requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface ApiResult<T> {
  data: T;
  meta?: PaginationMeta | Record<string, unknown>;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: object;
  signal?: AbortSignal;
  /** Internal: prevents refresh loops. */
  lastWord?: boolean;
  skipRefresh?: boolean;
}

const isMasterPath = (path: string) => path.startsWith('/master/');

/** Reads the readable CSRF cookie that the server sets alongside the auth cookies. */
export function readCsrfToken(path = ''): string | undefined {
  const match = document.cookie.match(
    isMasterPath(path) ? /(?:^|;\s*)master_csrf_token=([^;]+)/ : /(?:^|;\s*)csrf_token=([^;]+)/,
  );
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

type Renewal = 'renewed' | 'ended' | 'unavailable';
let inflightRefresh: Promise<Renewal> | null = null;

/**
 * Single-flight refresh: concurrent 401s share one refresh call. A server that is busy or down
 * says nothing about the session, so nobody is signed out for it.
 */
function refreshSession(): Promise<Renewal> {
  inflightRefresh ??= fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'X-CSRF-Token': readCsrfToken() ?? '' },
  })
    .then((res): Renewal => (res.ok ? 'renewed' : res.status === 401 || res.status === 403 ? 'ended' : 'unavailable'))
    .catch((): Renewal => 'unavailable')
    .finally(() => {
      inflightRefresh = null;
    });
  return inflightRefresh;
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const url = new URL(`${API_BASE}${path}`, window.location.origin);
  for (const [k, v] of Object.entries((query ?? {}) as Record<string, unknown>)) {
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
    url.searchParams.set(k, String(v));
  }
  return url.pathname + url.search;
}

const AUTH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

async function send<T>(path: string, opts: RequestOptions): Promise<ApiResult<T>> {
  const method = opts.method ?? 'GET';
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['X-CSRF-Token'] = readCsrfToken(path) ?? '';

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      credentials: 'include',
      headers,
      body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
      signal: opts.signal,
      keepalive: opts.lastWord,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }

  if (res.status === 401 && isMasterPath(path)) {
    if (path !== '/master/login') window.dispatchEvent(new CustomEvent(MASTER_SESSION_EXPIRED_EVENT));
  } else if (res.status === 401 && !opts.skipRefresh && !AUTH_PATHS.includes(path)) {
    const renewal = await refreshSession();
    if (renewal === 'renewed') return send<T>(path, { ...opts, skipRefresh: true });
    if (renewal === 'unavailable') {
      throw new ApiError(503, 'NETWORK_ERROR', 'The server is not answering right now. Please try again in a minute.');
    }
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
  } else if (res.status === 402) {
    window.dispatchEvent(new CustomEvent(SUBSCRIPTION_ENDED_EVENT));
  }

  const json = (await res.json().catch(() => null)) as
    ApiFailure | { success: true; data: T; meta?: ApiResult<T>['meta'] } | null;
  if (!res.ok || !json || json.success === false) {
    const err = json && json.success === false ? json.error : undefined;
    throw new ApiError(
      res.status,
      err?.code ?? 'INTERNAL_ERROR',
      err?.message ?? 'Something went wrong. Please try again.',
      err?.details,
      err?.requestId,
    );
  }
  return { data: json.data, meta: json.meta };
}

export const api = {
  get: <T>(path: string, query?: object, signal?: AbortSignal) => send<T>(path, { method: 'GET', query, signal }),
  post: <T>(path: string, body?: unknown) => send<T>(path, { method: 'POST', body }),
  patch: <T>(path: string, body?: unknown) => send<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown) => send<T>(path, { method: 'PUT', body }),
  /** Sent even while the page closes. It never renews the sign-in. */
  lastWord: (path: string, body: unknown) => {
    send(path, { method: 'POST', body, lastWord: true, skipRefresh: true }).catch(() => undefined);
  },
  delete: <T>(path: string) => send<T>(path, { method: 'DELETE' }),
  upload: <T>(path: string, form: FormData) => send<T>(path, { method: 'POST', body: form }),
};

/** Maps server field issues onto react-hook-form errors. Returns true when at least one matched. */
export function applyFieldIssues(
  issues: FieldIssue[] | undefined,
  setError: (name: never, error: { type: string; message: string }) => void,
): boolean {
  if (!issues?.length) return false;
  let matched = false;
  for (const issue of issues) {
    if (!issue.path || issue.path === '(root)') continue;
    setError(issue.path as never, { type: 'server', message: issue.message });
    matched = true;
  }
  return matched;
}
