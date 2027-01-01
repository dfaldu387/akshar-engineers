import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_VERSION,
  GO_LIVE_DATE,
  type ChatEvent,
  type ChatHome,
  type ChatMessage,
  type ChatUser,
  type CurrentAdmin,
} from '@akshar/shared';
import { DevelopmentNotice } from '../components/layout/development-notice';
import { TooltipProvider } from '../components/ui/tooltip';
import { AuthContext } from '../contexts/auth-context';
import { listenLive } from '../features/chat/chat-live';
import { OrderChat } from '../features/chat/order-chat';
import { ChatPage } from '../features/chat/chat-page';
import { ChatProvider, mergeMessage } from '../features/chat/chat-provider';
import { HuddleProvider } from '../features/chat/huddle-provider';
import { HuddleBar } from '../features/chat/huddle-view';
import { waitingCount } from '../features/chat/chat-context';
import { decodeMentions, encodeMentions, mentionLabels, parseMessage, plainText } from '../features/chat/chat-text';
import { EMOJI_GROUPS, replaceShortcodes } from '../features/chat/emoji-data';
import { chatReactionSchema } from '@akshar/shared';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = uuid(1);
const ASHA = uuid(2);
const RAVI = uuid(3);
const GENERAL = uuid(10);
const DM = uuid(11);

const user = (id: string, fullName: string, more: Partial<ChatUser> = {}): ChatUser => ({
  id,
  fullName,
  avatarUrl: null,
  jobTitle: null,
  email: `${fullName.split(' ')[0]!.toLowerCase()}@test.local`,
  phone: null,
  isActive: true,
  statusEmoji: null,
  statusText: null,
  dndUntil: null,
  presence: 'away',
  ...more,
});
let seq = 0;
const message = (more: Partial<ChatMessage> = {}): ChatMessage => {
  seq += 1;
  return {
    id: uuid(1000 + seq),
    seq,
    channelId: GENERAL,
    authorId: ASHA,
    parentId: null,
    broadcast: false,
    kind: 'user',
    body: `message ${seq}`,
    createdAt: new Date().toISOString(),
    editedAt: null,
    deletedAt: null,
    pinnedBy: null,
    mentions: [],
    files: [],
    reactions: [],
    replyCount: 0,
    replyUserIds: [],
    lastReplyAt: null,
    ...more,
  };
};
const ORDER = '99999999-9999-4999-8999-999999999999';
const conversation = {
  topic: null,
  description: null,
  isPrivate: false,
  isGeneral: false,
  record: null,
  isArchived: false,
  others: [],
  starred: false,
  hidden: false,
  notify: 'mentions' as const,
  lastReadSeq: 0,
  unread: 0,
  mentions: 0,
  lastMessageAt: null,
};
const home = (): ChatHome => ({
  users: [user(ME, 'Me Myself'), user(ASHA, 'Asha Patel', { presence: 'active' }), user(RAVI, 'Ravi Shah')],
  conversations: [
    { ...conversation, id: GENERAL, kind: 'channel', name: 'general', isGeneral: true, unread: 5, mentions: 2 },
    { ...conversation, id: DM, kind: 'dm', name: null, others: [RAVI], notify: 'all', unread: 1 },
  ],
  isAway: false,
  savedIds: [],
  dueReminders: 0,
  unreadThreads: 1,
  scheduled: 0,
  maxFileBytes: 1000,
  huddles: [],
  huddleRev: 0,
});

describe('chat text', () => {
  const inline = (s: string) => parseMessage(s).flatMap((b) => ('lines' in b ? b.lines.flat() : []));

  it('formats what is marked and leaves sizes, codes and addresses alone', () => {
    expect(inline('*bold* and _slanted_ ~gone~ `S-1269`')).toMatchObject([
      { type: 'bold' },
      { text: ' and ' },
      { type: 'italic' },
      { type: 'text' },
      { type: 'strike' },
      { type: 'text' },
      { type: 'code', text: 'S-1269' },
    ]);
    for (const plain of ['25*30*40 mm', 'file_name_new', '2 * 3 * 4', '~5 kg', 'a@b.com', '**']) {
      expect(inline(plain)).toEqual([{ type: 'text', text: plain }]);
    }
    expect(inline('see https://x.in/a_b_c?d=1, ok')).toMatchObject([
      { text: 'see ' },
      { type: 'link', href: 'https://x.in/a_b_c?d=1' },
      { text: ', ok' },
    ]);
    // Only web addresses become links.
    expect(inline('javascript:alert(1)')).toEqual([{ type: 'text', text: 'javascript:alert(1)' }]);
  });

  it('splits quotes, lists and code blocks', () => {
    const blocks = parseMessage('hello\n> quoted\n- one\n- two\n3. three\n```\n*raw*\n```\nend');
    expect(blocks.map((b) => b.type)).toEqual(['text', 'quote', 'list', 'list', 'code', 'text']);
    expect(blocks[3]).toMatchObject({ ordered: true, start: 3 });
    expect(blocks[4]).toEqual({ type: 'code', text: '*raw*' });
    expect(parseMessage('``` open')).toMatchObject([{ type: 'text' }]);
  });

  it('stores mentions by id and shows them by name, telling namesakes apart', () => {
    const people = [
      user(ASHA, 'Asha'),
      user(RAVI, 'Asha Patel'),
      user(ME, 'Raj'),
      { ...user(uuid(4), 'Raj'), email: 'r2@x.in' },
    ];
    const labels = mentionLabels(people);
    const text = 'Hi @asha patel, @Asha and @here; mail a@asha.com, @Raj (r2@x.in)';
    const stored = encodeMentions(text, labels);
    expect(stored).toBe(`Hi <@${RAVI}>, <@${ASHA}> and <!here>; mail a@asha.com, <@${uuid(4)}>`);
    expect(decodeMentions(stored, labels)).toBe('Hi @Asha Patel, @Asha and @here; mail a@asha.com, @Raj (r2@x.in)');
    expect(plainText(`*Hey* <@${ASHA}>\n> ok`, labels)).toBe('Hey @Asha ok');
  });

  it('offers only emoji that the server accepts, each once', () => {
    const all = EMOJI_GROUPS.flatMap((g) => g.emoji);
    for (const e of all) expect(chatReactionSchema.safeParse({ emoji: e.char, on: true }).success, e.code).toBe(true);
    const codes = all.map((e) => e.code);
    expect(codes.filter((c, i) => codes.indexOf(c) !== i)).toEqual([]);
    expect(replaceShortcodes('ok :thumbsup: at 10:30:45 :nope:')).toBe('ok 👍 at 10:30:45 :nope:');
  });
});

describe('live messages', () => {
  const data = (messages: ChatMessage[], hasNewer = false) => ({
    pages: [{ messages, hasOlder: false, hasNewer }],
    pageParams: [{}],
  });

  it('adds new messages once, replaces changed ones and leaves replies to their thread', () => {
    const first = message();
    const next = message();
    const added = mergeMessage(data([first]), next)!;
    expect(added.pages[0]!.messages).toEqual([first, next]);
    expect(mergeMessage(added, { ...next, body: 'edited' })!.pages[0]!.messages[1]!.body).toBe('edited');
    expect(mergeMessage(added, next)!.pages[0]!.messages).toHaveLength(2);
    expect(mergeMessage(added, message({ parentId: first.id }))!.pages[0]!.messages).toHaveLength(2);
    // While reading an old part of the conversation, a new message must not appear in the middle of it.
    expect(mergeMessage(data([first], true), message())!.pages[0]!.messages).toHaveLength(1);
  });

  it('counts direct messages, mentions and threads, but nothing muted', () => {
    const h = home();
    expect(waitingCount(h)).toBe(2 + 1 + 1);
    h.conversations[0]!.notify = 'none';
    expect(waitingCount(h)).toBe(2);
  });
});

class FakeEventSource {
  static last: FakeEventSource | null = null;
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  close() {
    this.readyState = 2;
  }
}
const live = (event: ChatEvent) => act(() => FakeEventSource.last!.onmessage!({ data: JSON.stringify(event) }));

describe('live connection', () => {
  beforeEach(() => {
    FakeEventSource.last = null;
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('BroadcastChannel', undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, 'locks');
  });

  it('gives the lock back when it was stopped before the lock was granted, as React does in development', async () => {
    // One holder at a time; granted a moment later, whatever happened to the asker meanwhile.
    let queue: Promise<unknown> = Promise.resolve();
    const request = (_name: string, _options: unknown, use: () => unknown) => (queue = queue.then(use));
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    listenLive(() => undefined)();
    const stop = listenLive(() => undefined);
    await waitFor(() => expect(FakeEventSource.last).not.toBeNull());
    stop();
  });

  it('connects again when the server has gone silent, and asks for what was missed', () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const stop = listenLive((e) => events.push(e.type));
    const first = FakeEventSource.last!;
    first.onopen!();
    vi.advanceTimersByTime(20_000);
    first.onmessage!({ data: '{"type":"ping"}' });
    vi.advanceTimersByTime(20_000);
    expect(FakeEventSource.last).toBe(first);
    vi.advanceTimersByTime(10_000);
    expect(FakeEventSource.last).not.toBe(first);
    expect(first.readyState).toBe(2);
    FakeEventSource.last!.onopen!();
    expect(events).toEqual(['resync']);
    stop();
  });
});

describe('chat page', () => {
  let messages: ChatMessage[];
  let calls: Array<{ method: string; path: string; body: Record<string, unknown> }>;
  let detail: object;

  beforeEach(() => {
    window.sessionStorage.clear();
    messages = [message({ body: 'first one' }), message({ body: `hello <@${ME}>`, authorId: RAVI })];
    calls = [];
    detail = {};
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const path = url.replace('/api/v1/chat', '');
        const method = init.method ?? 'GET';
        const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {};
        if (method !== 'GET') calls.push({ method, path, body });
        let data: unknown = { ok: true };
        if (path === '/home') data = home();
        else if (/\/messages\/[^/]+\/thread$/.test(path)) {
          data = { root: messages[0], replies: [], following: false, lastReadSeq: 0 };
        } else if (path.startsWith(`/channels/${GENERAL}/messages`)) {
          data =
            method === 'POST' ? message({ authorId: ME, ...body }) : { messages, hasOlder: false, hasNewer: false };
        } else if (path === `/channels/${GENERAL}`) {
          data = {
            ...conversation,
            id: GENERAL,
            kind: 'channel',
            name: 'general',
            isGeneral: true,
            isMember: true,
            createdBy: null,
            createdAt: new Date().toISOString(),
            memberIds: [ME, ASHA],
            ...detail,
          };
        } else if (path === `/orders/work_order/${ORDER}`) {
          data =
            method === 'POST'
              ? { channelId: GENERAL }
              : { type: 'work_order', channelId: null, messages: 3, unread: 2 };
        } else if (path === '/threads') data = [];
        return new Response(JSON.stringify({ success: true, data }), { status: 200 });
      }),
    );
  });

  function open(path = `/chat/${GENERAL}`, can: (...p: string[]) => boolean = () => true) {
    const admin = { id: ME, fullName: 'Me Myself' } as CurrentAdmin;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={{ admin, can } as never}>
          <TooltipProvider>
            <MemoryRouter initialEntries={[path]}>
              <ChatProvider>
                <HuddleProvider>
                  <HuddleBar />
                  <Routes>
                    <Route path="/chat/:view?" element={<ChatPage />} />
                    <Route path="/order" element={<OrderChat type="work_order" id={ORDER} />} />
                  </Routes>
                </HuddleProvider>
              </ChatProvider>
            </MemoryRouter>
          </TooltipProvider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
  }
  it('opens the chat of an order beside its page and lets someone outside the channel write', async () => {
    detail = {
      isGeneral: false,
      isMember: false,
      name: 'wo-r-1',
      memberIds: [ASHA],
      record: { type: 'work_order', id: ORDER },
    };
    messages = [message({ body: '*Day-End Report*', kind: 'report', authorId: null })];
    open('/order');
    await userEvent.click(await screen.findByRole('button', { name: 'Chat, 3 messages, 2 unread' }));
    const drawer = await screen.findByRole('complementary', { name: 'Order chat' });
    const box = await within(drawer).findByRole('textbox', { name: 'Message to wo-r-1' });
    expect(within(drawer).queryByRole('button', { name: 'Join channel' })).not.toBeInTheDocument();
    expect(await within(drawer).findByRole('article', { name: /^Day-End Report/ })).toBeInTheDocument();
    await userEvent.type(box, 'bar is short{Enter}');
    await waitFor(() => expect(sent(`/channels/${GENERAL}/messages`)[0]?.body.body).toBe('bar is short'));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close chat' }));
    expect(screen.queryByRole('complementary', { name: 'Order chat' })).not.toBeInTheDocument();
  });

  it('has no chat button for people who may not see the order', async () => {
    open('/order', (p) => p !== 'planning.view');
    await waitFor(() => expect(document.title).toMatch(/^\(4\)/));
    expect(screen.queryByRole('button', { name: /^Chat/ })).not.toBeInTheDocument();
  });

  const sent = (path: string) => calls.filter((c) => c.path === path);

  it('shows the conversation, marks it read and shows the badge in the tab title', async () => {
    document.title = 'ERP';
    open();
    expect(await screen.findByText('first one')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '@Me Myself' })).toBeInTheDocument();
    await waitFor(() => expect(sent(`/channels/${GENERAL}/read`)[0]?.body.seq).toBe(messages[1]!.seq));
    expect(document.title).toBe('(4) ERP');
    const list = screen.getByRole('navigation', { name: 'Conversations' });
    expect(within(list).getByRole('link', { name: /Ravi Shah/ })).toBeInTheDocument();
  });

  it('completes a mention from the list and sends it with Enter', async () => {
    open();
    const box = await screen.findByRole('textbox', { name: 'Message to general' });
    await userEvent.type(box, 'ask @ash');
    expect(await screen.findByRole('option', { name: /Asha Patel/ })).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(box).toHaveValue('ask @Asha Patel ');
    await userEvent.type(box, 'now :fire:{Shift>}{Enter}{/Shift}today{Enter}');
    await waitFor(() => expect(sent(`/channels/${GENERAL}/messages`)).toHaveLength(1));
    expect(sent(`/channels/${GENERAL}/messages`)[0]!.body.body).toBe(`ask <@${ASHA}> now 🔥\ntoday`);
    await waitFor(() => expect(box).toHaveValue(''));
  });

  it('keeps an unsent text when moving between conversations, and does not send blank ones', async () => {
    open();
    const box = await screen.findByRole('textbox', { name: 'Message to general' });
    await userEvent.type(box, '   {Enter}');
    expect(sent(`/channels/${GENERAL}/messages`)).toHaveLength(0);
    await userEvent.type(box, 'half written');
    await userEvent.click(screen.getByRole('link', { name: /Threads/ }));
    expect(await screen.findByText('No threads yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: /general/ }));
    expect(await screen.findByRole('textbox', { name: 'Message to general' })).toHaveValue('   half written');
  });

  it('shows live messages, typing, edits and deletions', async () => {
    open();
    await screen.findByText('first one');
    live({ type: 'typing', channelId: GENERAL, parentId: null, userId: ASHA });
    expect(await screen.findByText('Asha Patel is typing…')).toBeInTheDocument();
    const m = message({ body: 'just in' });
    live({ type: 'message', isNew: true, message: m, followers: [] });
    expect(await screen.findByText('just in')).toBeInTheDocument();
    expect(screen.queryByText('Asha Patel is typing…')).not.toBeInTheDocument();
    live({ type: 'message', isNew: false, message: { ...m, body: 'changed' }, followers: [] });
    expect(await screen.findByText('changed')).toBeInTheDocument();
    live({ type: 'message', isNew: false, message: { ...m, body: '', deletedAt: m.createdAt }, followers: [] });
    await waitFor(() => expect(screen.queryByText('changed')).not.toBeInTheDocument());
  });

  it('keeps one live connection, and a pending refresh, while moving between pages', async () => {
    open();
    await screen.findByText('first one');
    const connection = FakeEventSource.last;
    const loads = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/chat/home')).length;
    const before = loads();
    live({ type: 'home' });
    await userEvent.click(screen.getByRole('link', { name: /Threads/ }));
    await waitFor(() => expect(loads()).toBeGreaterThan(before));
    expect(FakeEventSource.last).toBe(connection);
    expect(connection!.readyState).toBe(1);
  });

  it('asks before deleting and hides what the person may not do', async () => {
    open(undefined, () => false);
    const other = (await screen.findByText('first one')).closest('article')!;
    fireEvent.pointerDown(within(other).getByRole('button', { name: 'More actions' }), { button: 0 });
    expect(await screen.findByRole('menuitem', { name: 'Copy text' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete message' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Edit message' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New channel' })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');

    const own = message({ authorId: ME, body: 'mine' });
    live({ type: 'message', isNew: true, message: own, followers: [] });
    const row = (await screen.findByText('mine')).closest('article')!;
    fireEvent.pointerDown(within(row).getByRole('button', { name: 'More actions' }), { button: 0 });
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete message' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete message' }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: `/messages/${own.id}` }));
  });

  it('shows open huddles, rings and lets the reader decline', async () => {
    open();
    await screen.findByText('first one');
    const member = { session: uuid(90), muted: false, camera: false, sharing: false, handRaised: false };
    const huddle = { channelId: DM, startedAt: new Date().toISOString(), members: [{ ...member, userId: RAVI }] };
    live({ type: 'huddle', channelId: DM, rev: 5, huddle });
    expect(await screen.findByRole('link', { name: /Ravi Shah.*Huddle: 1/ })).toBeInTheDocument();
    // News that was overtaken on the way changes nothing.
    live({ type: 'huddle', channelId: DM, rev: 4, huddle: null });
    expect(screen.getByRole('link', { name: /Ravi Shah.*Huddle: 1/ })).toBeInTheDocument();

    live({ type: 'huddle-ring', channelId: DM, userId: RAVI });
    const popup = await screen.findByRole('alertdialog', { name: 'Ravi Shah is calling' });
    await userEvent.click(within(popup).getByRole('button', { name: 'Decline' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(sent(`/channels/${DM}/huddle/decline`)).toHaveLength(1);

    // It stops ringing when the caller gives up.
    live({ type: 'huddle-ring', channelId: DM, userId: RAVI });
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    live({ type: 'huddle', channelId: DM, rev: 6, huddle: null });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

    // This browser cannot do it, so nobody is called.
    await userEvent.click(screen.getByRole('button', { name: /^Start a huddle/ }));
    expect(sent(`/channels/${GENERAL}/huddle`)).toHaveLength(0);
    expect(screen.queryByRole('region', { name: 'Huddle' })).not.toBeInTheDocument();
  });
});

describe('development notice', () => {
  it('names the version and the go-live date', () => {
    render(<DevelopmentNotice />);
    expect(screen.getByRole('note')).toHaveTextContent(
      `This system is under development·Version ${APP_VERSION}·Go-live on ${GO_LIVE_DATE}`,
    );
  });
});
