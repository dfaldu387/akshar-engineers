import type { ApiFailure, LiveDashboard, TvConnectInput, TvJob, TvPairing, TvScreen } from '@akshar/shared';
import { API_BASE, ApiError, api, readCsrfToken } from '../lib/api';

/** How often the live pages ask for new figures. */
export const LIVE_MS = 15_000;

export const liveService = {
  get: async (day?: string) => (await api.get<LiveDashboard>('/dashboard/live', { day })).data,
  screens: async () => (await api.get<TvScreen[]>('/dashboard/screens')).data,
  connect: (input: TvConnectInput) => api.post('/dashboard/screens', input),
  disconnect: (id: string) => api.delete(`/dashboard/screens/${id}`),
};

/**
 * Requests of a television. They do not go through `api`: a screen has no sign-in to renew, and must never send
 * anybody to the sign-in page.
 */
async function tv<T>(path: string, body?: object): Promise<T> {
  const stop = new AbortController();
  const timer = window.setTimeout(() => stop.abort(), 12_000);
  try {
    const res = await fetch(`${API_BASE}/tv/${path}`, {
      method: body ? 'POST' : 'GET',
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json', 'X-CSRF-Token': readCsrfToken() ?? '' } : {},
      body: body && JSON.stringify(body),
      signal: stop.signal,
    });
    const json = (await res.json()) as ApiFailure | { success: true; data: T };
    if (json.success) return json.data;
    throw new ApiError(res.status, json.error.code, json.error.message);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server');
  } finally {
    window.clearTimeout(timer);
  }
}

export const tvService = {
  pair: () => tv<TvPairing>('pair', {}),
  claim: (secret: string) => tv<{ status: 'waiting' | 'connected' | 'expired' }>('claim', { secret }),
  live: () => tv<LiveDashboard>('live'),
  job: (id: string) => tv<TvJob>(`jobs/${encodeURIComponent(id)}`),
};
