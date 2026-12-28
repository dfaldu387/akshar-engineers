import type { ChatEvent } from '@akshar/shared';
import { API_BASE } from '../../lib/api';
import { chatService } from '../../services/chat.service';

/** `resync`: the connection was away for a moment, so anything may have been missed. */
export type LiveEvent = Exclude<ChatEvent, { type: 'ping' }> | { type: 'resync' };

/** The server is heard every 10 seconds. After this long without it the connection is dead, even if it looks open. */
const SILENCE_MS = 25_000;

/**
 * Listens for live events. A browser allows few connections to one site, so of all open tabs only one
 * holds the connection and passes the events on to the others. When it closes, another tab takes over.
 */
export function listenLive(onEvent: (event: LiveEvent, isLeader: boolean) => void): () => void {
  if (typeof EventSource === 'undefined') return () => undefined;
  const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('akshar-chat');
  const stop = new AbortController();
  let source: EventSource | null = null;
  let timer = 0;
  let failures = 0;
  let wasOpen = false;
  let heard = Date.now();

  const emit = (event: LiveEvent) => {
    others?.postMessage(event);
    onEvent(event, true);
  };
  const open = () => {
    if (stop.signal.aborted) return;
    source?.close();
    heard = Date.now();
    source = new EventSource(`${API_BASE}/chat/stream`, { withCredentials: true });
    source.onopen = () => {
      failures = 0;
      heard = Date.now();
      if (wasOpen) emit({ type: 'resync' });
      wasOpen = true;
    };
    source.onmessage = (e: MessageEvent<string>) => {
      heard = Date.now();
      const event = JSON.parse(e.data) as ChatEvent;
      if (event.type !== 'ping') emit(event);
    };
    source.onerror = () => {
      // The browser reconnects by itself unless the server refused, which it does when the sign-in has to be renewed.
      if (source?.readyState !== EventSource.CLOSED) return;
      wasOpen = true;
      // A server that restarts is back within seconds. One that keeps refusing is asked only once a minute.
      const wait = failures < 20 ? Math.min(5000, 1000 * 2 ** failures) : 60_000;
      failures += 1;
      timer = window.setTimeout(() => {
        // Any request renews the sign-in when needed, or ends the session.
        chatService.home().then(open, () => source?.onerror?.(new Event('error')));
      }, wait);
    };
  };

  // A computer that slept, a changed network or a restarted server can leave a connection that never says anything.
  const watchdog = window.setInterval(() => {
    if (source?.readyState !== EventSource.OPEN && source?.readyState !== EventSource.CONNECTING) return;
    if (Date.now() - heard < SILENCE_MS) return;
    wasOpen = true;
    open();
  }, 5000);

  if (others) others.onmessage = (e: MessageEvent<LiveEvent>) => onEvent(e.data, false);
  if (navigator.locks) {
    navigator.locks
      .request('akshar-chat', { signal: stop.signal }, () => {
        // Granted just after this was stopped: keeping it would shut out every other tab for good.
        if (stop.signal.aborted) return undefined;
        open();
        return new Promise<void>((resolve) => stop.signal.addEventListener('abort', () => resolve()));
      })
      .catch(() => undefined);
  } else open();

  return () => {
    stop.abort();
    window.clearTimeout(timer);
    window.clearInterval(watchdog);
    source?.close();
    others?.close();
  };
}

/* Huddles listen to the same connection. */

export type HuddleEvent = Extract<LiveEvent, { type: `huddle${string}` | 'resync' }>;
type HuddleListener = (event: HuddleEvent, isLeader: boolean) => void;
const huddleListeners = new Set<HuddleListener>();

export function onHuddleEvent(listener: HuddleListener): () => void {
  huddleListeners.add(listener);
  return () => void huddleListeners.delete(listener);
}

export function passToHuddles(event: HuddleEvent, isLeader: boolean): void {
  for (const listener of huddleListeners) listener(event, isLeader);
}

/* Who is typing. Kept apart from the rest so that a keystroke does not redraw every message. */

const TYPING_MS = 6000;
type Typing = ReadonlyMap<string, readonly string[]>;
let typing: Typing = new Map();
const watchers = new Set<() => void>();
const timers = new Map<string, number>();
const placeOf = (channelId: string, parentId: string | null) => parentId ?? channelId;

function update(place: string, change: (ids: readonly string[]) => readonly string[]): void {
  typing = new Map(typing).set(place, change(typing.get(place) ?? []));
  for (const w of watchers) w();
}

export const typingStore = {
  subscribe(watcher: () => void) {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
  get: () => typing,
  add(channelId: string, parentId: string | null, userId: string) {
    const place = placeOf(channelId, parentId);
    update(place, (ids) => (ids.includes(userId) ? ids : [...ids, userId]));
    window.clearTimeout(timers.get(place + userId));
    timers.set(
      place + userId,
      window.setTimeout(() => typingStore.remove(channelId, parentId, userId), TYPING_MS),
    );
  },
  remove(channelId: string, parentId: string | null, userId: string) {
    const place = placeOf(channelId, parentId);
    if (typing.get(place)?.includes(userId)) update(place, (ids) => ids.filter((id) => id !== userId));
  },
};
