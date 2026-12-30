import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import type { ChatMessage, ChatMessagePage, ChatPresence, ChatThread } from '@akshar/shared';
import { useAuth } from '../../hooks/use-auth';
import { chatService } from '../../services/chat.service';
import { authorOf, ChatContext, messagePath, waitingCount, type ChatContextValue } from './chat-context';
import { listenLive, passToHuddles, typingStore, type LiveEvent } from './chat-live';
import { mentionLabels, plainText } from './chat-text';
import { chatSettings, playSound, showDesktopNote } from './chat-settings';

export const HOME_KEY = ['chat', 'home'];
const IDLE_MS = 10 * 60_000;
const LAST_ACTIVE = 'akshar.chat.last-active';

/** Puts a new or changed message into every loaded page of its conversation. */
export function mergeMessage(
  data: InfiniteData<ChatMessagePage> | undefined,
  message: ChatMessage,
): InfiniteData<ChatMessagePage> | undefined {
  if (!data) return data;
  let known = false;
  const pages = data.pages.map((page) => {
    if (!page.messages.some((m) => m.id === message.id)) return page;
    known = true;
    return { ...page, messages: page.messages.map((m) => (m.id === message.id ? message : m)) };
  });
  const [latest, ...rest] = pages;
  const shown = !message.parentId || message.broadcast;
  // The first page is the newest one. While newer messages are still to be loaded, this one comes with them.
  if (!known && shown && latest && !latest.hasNewer && message.seq > (latest.messages.at(-1)?.seq ?? 0)) {
    return { ...data, pages: [{ ...latest, messages: [...latest.messages, message] }, ...rest] };
  }
  return known ? { ...data, pages } : data;
}

function mergeReply(thread: ChatThread | undefined, message: ChatMessage): ChatThread | undefined {
  if (!thread) return thread;
  if (thread.root.id === message.id) return { ...thread, root: message };
  if (message.parentId !== thread.root.id) return thread;
  const others = thread.replies.filter((r) => r.id !== message.id);
  const replies = message.deletedAt ? others : [...others, message].sort((a, b) => a.seq - b.seq);
  return { ...thread, replies };
}

/** Holds the live connection while someone is signed in, whatever page they are on. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const meId = useAuth().admin!.id;
  const home = useQuery({ queryKey: HOME_KEY, queryFn: chatService.home, refetchInterval: 120_000 });
  const [presence, setPresence] = useState<ReadonlyMap<string, ChatPresence>>(new Map());
  const viewing = useRef<string | null>(null);

  // A fresh overview is more recent than any single event.
  useEffect(() => setPresence(new Map()), [home.data]);

  const users = useMemo(() => new Map((home.data?.users ?? []).map((u) => [u.id, u])), [home.data?.users]);
  const labels = useMemo(() => mentionLabels(home.data?.users ?? []), [home.data?.users]);

  const receive = useCallback(
    (message: ChatMessage) => {
      queryClient.setQueriesData<InfiniteData<ChatMessagePage>>(
        { queryKey: ['chat', 'messages', message.channelId] },
        (data) => mergeMessage(data, message),
      );
      queryClient.setQueryData<ChatThread>(['chat', 'thread', message.parentId ?? message.id], (thread) =>
        mergeReply(thread, message),
      );
    },
    [queryClient],
  );

  const value = useMemo<ChatContextValue>(
    () => ({
      home: home.data,
      error: home.data ? null : home.error,
      retry: () => void home.refetch(),
      meId,
      users,
      colleagues: [...users.values()].filter((u) => u.isActive && u.id !== meId),
      labels,
      nameOf: (id) => (id ? (users.get(id)?.fullName ?? 'Someone') : 'Former user'),
      presenceOf: (id) => presence.get(id) ?? users.get(id)?.presence ?? 'away',
      conversation: (id) => home.data?.conversations.find((c) => c.id === id),
      setViewing: (id) => {
        viewing.current = id;
      },
      receive,
    }),
    // `refetch` never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [home.data, home.error, meId, users, labels, presence, receive],
  );

  const latest = useRef(value);
  // `navigate` is new on every page. The live connection must outlive that, so it is read from here.
  const go = useRef(navigate);
  useEffect(() => {
    latest.current = value;
    go.current = navigate;
  }, [value, navigate]);

  useEffect(() => {
    let timer = 0;
    /** Many events come together; the overview and lists are loaded once for all of them. */
    const reloadSoon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: HOME_KEY });
        void queryClient.invalidateQueries({ queryKey: ['chat', 'list'] });
      }, 250);
    };

    const notify = (message: ChatMessage, title: string, isLeader: boolean) => {
      const chat = latest.current;
      const me = chat.users.get(chat.meId);
      if (me?.dndUntil && new Date(me.dndUntil) > new Date()) return;
      const hidden = document.visibilityState === 'hidden';
      if (hidden && !isLeader) return;
      const text = plainText(message.body, chat.labels) || message.files[0]?.name || '';
      const openIt = () => go.current(messagePath(message));
      if (!hidden) {
        toast(title, {
          id: message.id,
          description: text.slice(0, 140),
          action: { label: 'Open', onClick: openIt },
        });
      } else if (chatSettings.get().desktop) {
        showDesktopNote(title, text.slice(0, 140), message.id, openIt);
      }
      if (chatSettings.get().sound) playSound();
    };

    const onMessage = (event: Extract<LiveEvent, { type: 'message' }>, isLeader: boolean) => {
      const { message } = event;
      receive(message);
      reloadSoon();
      if (!event.isNew) return;
      if (message.authorId) typingStore.remove(message.channelId, message.parentId, message.authorId);
      const chat = latest.current;
      if (message.authorId === chat.meId || !['user', 'report'].includes(message.kind)) return;
      if (viewing.current === message.channelId && document.visibilityState === 'visible') return;
      const conversation = chat.conversation(message.channelId);
      const level = conversation?.notify ?? 'all';
      const personal = message.mentions.includes(chat.meId) || event.followers.includes(chat.meId);
      const inList = !message.parentId || message.broadcast;
      if (level === 'none' || (!personal && (level === 'mentions' || !inList))) return;
      const author = authorOf(chat, message);
      const where = conversation?.name ? ` in #${conversation.name}` : '';
      notify(message, `${author}${message.parentId ? ' replied' : ''}${where}`, isLeader);
    };

    const stop = listenLive((event, isLeader) => {
      switch (event.type) {
        case 'message':
          return onMessage(event, isLeader);
        case 'typing':
          return typingStore.add(event.channelId, event.parentId, event.userId);
        case 'presence':
          return setPresence((p) => new Map(p).set(event.userId, event.presence));
        case 'home':
          return reloadSoon();
        case 'channel':
          return void queryClient.invalidateQueries({ queryKey: ['chat', 'detail', event.channelId] });
        case 'reminder':
          reloadSoon();
          return notify(event.message, 'Reminder', isLeader);
        case 'huddle':
        case 'huddle-ring':
        case 'huddle-declined':
        case 'huddle-reaction':
        case 'huddle-signal':
          return passToHuddles(event, isLeader);
        case 'resync':
          passToHuddles(event, isLeader);
          return void queryClient.invalidateQueries({ queryKey: ['chat'] });
      }
    });
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [queryClient, receive]);

  useIdleReport();

  const waiting = waitingCount(home.data);
  useEffect(() => {
    const title = document.title.replace(/^\(\d+\+?\) /, '');
    document.title = waiting > 0 ? `(${waiting > 99 ? '99+' : waiting}) ${title}` : title;
    return () => {
      document.title = title;
    };
  }, [waiting]);

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

/** Shows someone as away after ten minutes without touching any open tab. */
function useIdleReport(): void {
  useEffect(() => {
    let wrote = 0;
    let reported = false;
    const report = (idle: boolean) => {
      if (idle === reported) return;
      reported = idle;
      chatService.setIdle(idle).catch(() => undefined);
    };
    const onInput = () => {
      if (Date.now() - wrote < 30_000) return;
      wrote = Date.now();
      window.localStorage.setItem(LAST_ACTIVE, String(wrote));
      report(false);
    };
    onInput();
    const timer = window.setInterval(() => {
      report(Date.now() - Number(window.localStorage.getItem(LAST_ACTIVE) ?? 0) > IDLE_MS);
    }, 60_000);
    const events = ['pointerdown', 'keydown', 'wheel', 'pointermove'] as const;
    for (const e of events) window.addEventListener(e, onInput, { passive: true });
    return () => {
      window.clearInterval(timer);
      for (const e of events) window.removeEventListener(e, onInput);
    };
  }, []);
}
