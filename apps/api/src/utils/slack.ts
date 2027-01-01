import type { Request } from 'express';
import { describeDevice } from '@akshar/shared';
import { env } from '../config/env.js';

const moment = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
/** The three characters Slack reads as markup, so a name cannot mention a channel or carry a link. */
const plain = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export interface SignIn {
  name: string;
  /** The roles held, or what else the person is. */
  role: string;
  /** The company, or the master panel. */
  place: string;
}

/**
 * Tells the Slack channel of SLACK_LOGIN_WEBHOOK_URL that someone signed in; does nothing without it. Nobody waits
 * for Slack: when it is slow or refuses, the sign-in goes on and the server log says so.
 */
export function announceSignIn({ name, role, place }: SignIn, req: Request): void {
  const url = env.SLACK_LOGIN_WEBHOOK_URL;
  if (!url) return;
  const text = [
    `${plain(name)} signed in to ${plain(env.APP_NAME)}`,
    [role, place, describeDevice(req.get('user-agent')), `${moment.format(new Date())} IST`]
      .filter(Boolean)
      .map(plain)
      .join(' · '),
  ].join('\n');
  void fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(5000),
  })
    .then((res) => {
      if (!res.ok) console.warn(`[slack] sign-in message refused: HTTP ${res.status}`);
    })
    // The address is a secret: whoever has it can post in the channel. It is never written to the log.
    .catch((err: unknown) => console.warn(`[slack] sign-in message not sent: ${err instanceof Error ? err.name : ''}`));
}
