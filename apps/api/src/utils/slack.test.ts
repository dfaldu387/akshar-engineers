import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeDevice } from '@akshar/shared';
import { env } from '../config/env.js';
import { resetDatabase, SUPER_ADMIN, TestClient } from '../test/helpers.js';

const URL = 'https://hooks.slack.com/services/T0/B0/test';
const post = vi.fn(async (_url: string, _init: RequestInit) => new Response('ok'));
const signIn = (password: string) => new TestClient().login(SUPER_ADMIN.email, password);
const text = () => JSON.parse(String(post.mock.calls[0]![1].body)).text as string;

beforeAll(resetDatabase);
beforeEach(() => {
  post.mockClear();
  vi.stubGlobal('fetch', post);
  env.SLACK_LOGIN_WEBHOOK_URL = URL;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  env.SLACK_LOGIN_WEBHOOK_URL = '';
});

describe('sign-in message in Slack', () => {
  it('says who signed in, and neither their email nor their password', async () => {
    expect((await signIn(SUPER_ADMIN.password)).status).toBe(200);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toBe(URL);
    expect(text()).toMatch(/^Super Test signed in to .+\nSuper Admin · Akshar Engineers · .+ IST$/);
    expect(text()).not.toContain(SUPER_ADMIN.email);
    expect(text()).not.toContain(SUPER_ADMIN.password);
  });

  it('is not sent for a wrong password, or without an address', async () => {
    expect((await signIn('Wrong-password-1')).status).toBe(401);
    env.SLACK_LOGIN_WEBHOOK_URL = '';
    expect((await signIn(SUPER_ADMIN.password)).status).toBe(200);
    expect(post).not.toHaveBeenCalled();
  });

  it('never stops a sign-in, and keeps the address out of the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    post.mockRejectedValueOnce(new TypeError(`cannot reach ${URL}`));
    expect((await signIn(SUPER_ADMIN.password)).status).toBe(200);
    post.mockResolvedValueOnce(new Response('no_service', { status: 404 }));
    expect((await signIn(SUPER_ADMIN.password)).status).toBe(200);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    expect(JSON.stringify(warn.mock.calls)).not.toContain('hooks.slack.com');
  });
});

it('names the device', () => {
  const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
  expect(describeDevice(`Mozilla/5.0 (Windows NT 10.0; Win64) ${chrome}`)).toBe('Chrome on Windows');
  expect(describeDevice(`Mozilla/5.0 (Linux; Android 14) ${chrome}`)).toBe('Chrome on Android');
  expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18 like Mac OS X) Version/18 Safari/604.1')).toBe(
    'Safari on iOS',
  );
  expect(describeDevice(null)).toBe('Unknown device');
});
