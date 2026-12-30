import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ArrowDown, ChevronLeft, Headphones, Info, Star, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import type { ChatConversationDetail, ChatMessage, ChatPageQuery } from '@akshar/shared';
import { ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { chatService } from '../../services/chat.service';
import { attempt } from './chat-actions';
import { canWriteIn, conversationTitle, recordPath, useChat } from './chat-context';
import { ConversationIcon, dayLabel, PanelHeader } from './chat-parts';
import { Composer } from './composer';
import { DetailsPanel } from './details-panel';
import { useHuddle } from './huddle-context';
import { MessageItem } from './message-item';
import { ThreadPanel } from './thread-panel';
import { TypingLine } from './typing-line';

const GROUP_MS = 5 * 60_000;
const NEAR_END = 60;
/** Live events only reach members. Others see new messages after this long. */
export const OUTSIDE_MS = 10_000;

export const isGrouped = (m: ChatMessage, before: ChatMessage | undefined) =>
  Boolean(before) &&
  before!.kind === 'user' &&
  m.kind === 'user' &&
  !before!.deletedAt &&
  before!.authorId === m.authorId &&
  !m.parentId &&
  Date.parse(m.createdAt) - Date.parse(before!.createdAt) < GROUP_MS;

/** Says who will not be told, since mentioning someone does not bring them into the conversation. */
export function warnOutsiders(chat: ReturnType<typeof useChat>, body: string, memberIds: string[]): void {
  const outside = [...body.matchAll(/<@([0-9a-f-]{36})>/g)].map((m) => m[1]!).filter((id) => !memberIds.includes(id));
  if (outside.length > 0) {
    const names = [...new Set(outside)].map(chat.nameOf).join(', ');
    toast.info(`Not in this conversation, so not notified: ${names}`);
  }
}

/** Starts or joins the huddle of a conversation. */
function HuddleButton({ conversation: c }: { conversation: ChatConversationDetail }) {
  const { huddleOf, state, join } = useHuddle();
  const possible = c.isMember && !c.isArchived && c.memberIds.length > 1;
  useEffect(() => {
    if (!possible) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.code !== 'KeyH') return;
      e.preventDefault();
      join(c.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [possible, join, c.id]);
  if (!possible) return null;
  const huddle = huddleOf(c.id);
  const inside = state?.channelId === c.id;
  const label = inside ? 'Open the huddle' : huddle ? 'Join the huddle' : 'Start a huddle (Ctrl+Shift+H)';
  return (
    <Button
      variant={huddle && !inside ? 'secondary' : 'ghost'}
      size="sm"
      aria-label={label}
      title={label}
      className={cn((huddle || inside) && 'text-success hover:text-success')}
      onClick={() => join(c.id)}
    >
      <Headphones aria-hidden="true" />
      {huddle ? `${inside ? '' : 'Join · '}${huddle.members.length}` : null}
    </Button>
  );
}

function MessageList({
  detail,
  anchor,
  openThread,
  editing,
  setEditing,
  onLoaded,
}: {
  detail: ChatConversationDetail;
  anchor: string | null;
  openThread: (rootId: string) => void;
  editing: string | null;
  setEditing: (id: string | null) => void;
  onLoaded: (messages: ChatMessage[]) => void;
}) {
  const chat = useChat();
  const [, setParams] = useSearchParams();
  const { id: channelId, isMember } = detail;
  const conversation = chat.conversation(channelId);
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const atEnd = useRef(anchor === null);
  const before = useRef({ first: '', height: 0, jumped: false });
  const readUpTo = useRef(conversation?.lastReadSeq ?? 0);
  /** After "mark unread" the conversation stays unread until it is opened again. */
  const keepUnread = useRef(false);
  const [newAfter, setNewAfter] = useState<number | null>(
    conversation && conversation.unread > 0 ? conversation.lastReadSeq : null,
  );
  const [away, setAway] = useState(anchor !== null);

  const query = useInfiniteQuery({
    queryKey: ['chat', 'messages', channelId, anchor],
    queryFn: ({ pageParam }) => chatService.messages(channelId, pageParam),
    initialPageParam: (anchor ? { around: anchor } : {}) as ChatPageQuery,
    // The first page is the newest: "next" goes back in time and "previous" towards now.
    getNextPageParam: (page): ChatPageQuery | undefined =>
      page.hasOlder && page.messages[0] ? { before: page.messages[0].seq } : undefined,
    getPreviousPageParam: (page): ChatPageQuery | undefined => {
      const last = page.messages.at(-1);
      return page.hasNewer && last ? { after: last.seq } : undefined;
    },
    // Always fresh when opened; live events keep it so while it is open.
    staleTime: 0,
    gcTime: 60_000,
    refetchInterval: isMember ? false : OUTSIDE_MS,
  });
  const { fetchNextPage, fetchPreviousPage, hasNextPage, hasPreviousPage, isFetchingNextPage, isFetchingPreviousPage } =
    query;
  const messages = useMemo(
    () =>
      [...(query.data?.pages ?? [])]
        .reverse()
        .flatMap((p) => p.messages)
        .filter((m) => !m.deletedAt || m.replyCount > 0),
    [query.data],
  );
  useEffect(() => onLoaded(messages), [messages, onLoaded]);

  const markRead = useCallback(() => {
    const last = messages.at(-1);
    if (!isMember || !last || !atEnd.current || keepUnread.current || hasPreviousPage) return;
    if (document.visibilityState !== 'visible' || !document.hasFocus() || last.seq <= readUpTo.current) return;
    readUpTo.current = last.seq;
    chatService.markRead(channelId, last.seq).catch(() => {
      readUpTo.current = 0;
    });
  }, [messages, isMember, hasPreviousPage, channelId]);

  const toEnd = () => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || messages.length === 0) return;
    const state = before.current;
    const first = messages[0]!.id;
    if (anchor && !state.jumped) {
      el.querySelector(`[data-message="${anchor}"]`)?.scrollIntoView({ block: 'center' });
      state.jumped = true;
    } else if (atEnd.current) {
      toEnd();
    } else if (state.first && state.first !== first) {
      // Older messages were added above; stay on the same one.
      el.scrollTop += el.scrollHeight - state.height;
    }
    state.first = first;
    state.height = el.scrollHeight;
    markRead();
  }, [messages, anchor, markRead]);

  // A picture that loads, or a composer that grows, must not push the newest message out of sight.
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (atEnd.current) toEnd();
      if (box.current) before.current.height = box.current.scrollHeight;
    });
    observer.observe(box.current!);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, [query.isPending]);

  useEffect(() => {
    window.addEventListener('focus', markRead);
    document.addEventListener('visibilitychange', markRead);
    return () => {
      window.removeEventListener('focus', markRead);
      document.removeEventListener('visibilitychange', markRead);
    };
  }, [markRead]);

  const loadOlder = hasNextPage && !isFetchingNextPage && !query.isFetchNextPageError;
  const loadNewer = hasPreviousPage && !isFetchingPreviousPage && !query.isFetchPreviousPageError;
  const onScroll = () => {
    const el = box.current!;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    atEnd.current = left < NEAR_END && !hasPreviousPage;
    setAway(!atEnd.current);
    if (atEnd.current) markRead();
    if (el.scrollTop < 300 && loadOlder) void fetchNextPage();
    if (left < 300 && loadNewer) void fetchPreviousPage();
  };
  // A page may be too short to scroll at all.
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight <= el.clientHeight && loadOlder) void fetchNextPage();
  }, [messages, loadOlder, fetchNextPage]);

  const onMarkUnread = useCallback(
    (m: ChatMessage) => {
      keepUnread.current = true;
      setNewAfter(m.seq - 1);
      void attempt(chatService.markRead(channelId, m.seq - 1, true), 'Marked as unread');
    },
    [channelId],
  );

  if (query.isPending) {
    return (
      <div ref={box} className="flex-1 overflow-hidden">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }
  if (query.isError && !query.data) {
    return (
      <div ref={box} className="flex-1">
        <ErrorState message={query.error.message} onRetry={() => query.refetch()} />
      </div>
    );
  }
  const firstNew =
    newAfter === null
      ? undefined
      : messages.find(
          (m) =>
            m.seq > newAfter && (m.authorId !== chat.meId || keepUnread.current) && ['user', 'report'].includes(m.kind),
        );
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        onScroll={onScroll}
        tabIndex={0}
        role="log"
        aria-label="Messages"
        className="flex-1 overflow-y-auto pb-2 [overflow-anchor:none] focus-visible:outline-none"
      >
        <div ref={content}>
          {hasNextPage ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              {query.isFetchNextPageError ? (
                <Button variant="link" size="sm" onClick={() => void fetchNextPage()}>
                  Older messages could not be loaded. Try again
                </Button>
              ) : (
                'Loading older messages…'
              )}
            </p>
          ) : (
            <Beginning detail={detail} />
          )}
          {messages.map((m, i) => {
            const previous = messages[i - 1];
            const newDay = !previous || dayLabel(previous.createdAt) !== dayLabel(m.createdAt);
            const isFirstNew = m.id === firstNew?.id;
            return (
              <Fragment key={m.id}>
                {newDay ? (
                  <div className="my-2 flex items-center gap-3 px-4" role="separator">
                    <span className="h-px flex-1 bg-border" />
                    <span className="rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      {dayLabel(m.createdAt)}
                    </span>
                    <span className="h-px flex-1 bg-border" />
                  </div>
                ) : null}
                {isFirstNew ? (
                  <div
                    className="my-1 flex items-center gap-2 px-4 text-xs font-semibold text-destructive"
                    role="separator"
                  >
                    <span className="h-px flex-1 bg-destructive/50" /> New
                  </div>
                ) : null}
                <MessageItem
                  message={m}
                  grouped={!newDay && !isFirstNew && isGrouped(m, previous)}
                  highlighted={m.id === anchor}
                  canWrite={canWriteIn(detail)}
                  memberIds={detail.memberIds}
                  editing={editing === m.id}
                  onEdit={setEditing}
                  onOpenThread={openThread}
                  onMarkUnread={isMember ? onMarkUnread : undefined}
                />
              </Fragment>
            );
          })}
        </div>
      </div>
      {away ? (
        <Button
          size="sm"
          variant="outline"
          className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full shadow-overlay"
          onClick={() => {
            if (anchor) {
              setParams((p) => {
                p.delete('m');
                return p;
              });
            } else {
              atEnd.current = true;
              setAway(false);
              toEnd();
              markRead();
            }
          }}
        >
          <ArrowDown aria-hidden="true" />
          {(conversation?.unread ?? 0) > 0 ? `${conversation!.unread} new` : 'Latest messages'}
        </Button>
      ) : null}
    </div>
  );
}

/** What is shown above the first message of a conversation. */
function Beginning({ detail }: { detail: ChatConversationDetail }) {
  const chat = useChat();
  const others = detail.memberIds.filter((id) => id !== chat.meId);
  return (
    <div className="px-4 pb-2 pt-6">
      <p className="text-xl font-semibold">
        {detail.name ? `# ${detail.name}` : conversationTitle(chat, { name: null, others })}
      </p>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        {detail.kind === 'channel'
          ? (detail.description ?? `This is the beginning of #${detail.name}.`)
          : others.length === 0
            ? 'Your own space for notes, links and files. Nobody else can see it.'
            : 'This conversation is only between you. Nobody else can read it, whatever their role.'}
      </p>
    </div>
  );
}

/** `onClose` is given beside an order: only one part is shown at a time, and it closes instead of going back. */
export function Conversation({ channelId, onClose }: { channelId: string; onClose?: () => void }) {
  const chat = useChat();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const anchor = params.get('m');
  const thread = params.get('thread');
  const info = params.get('info');
  const [editing, setEditing] = useState<string | null>(null);
  const loaded = useRef<ChatMessage[]>([]);
  const detail = useQuery({ queryKey: ['chat', 'detail', channelId], queryFn: () => chatService.detail(channelId) });
  const conversation = chat.conversation(channelId);
  const { setViewing } = chat;

  // While the list is being read back in time, new messages should still be announced.
  useEffect(() => {
    setViewing(channelId);
    return () => setViewing(null);
  }, [channelId, setViewing]);

  const setPanel = useCallback(
    (name: 'thread' | 'info', value: string | null) =>
      setParams(
        (p) => {
          p.delete('thread');
          p.delete('info');
          if (value) p.set(name, value);
          return p;
        },
        { replace: true },
      ),
    [setParams],
  );
  const openThread = useCallback((rootId: string) => setPanel('thread', rootId), [setPanel]);
  const onLoaded = useCallback((messages: ChatMessage[]) => {
    loaded.current = messages;
  }, []);

  if (detail.isPending) return <LoadingSkeleton rows={8} />;
  if (detail.isError) {
    return (
      <div className="flex-1">
        <ErrorState message={detail.error.message} onRetry={() => detail.refetch()} />
        <p className="text-center">
          <Button variant="link" onClick={onClose ?? (() => navigate('/chat'))}>
            {onClose ? 'Close' : 'Back to Team Chat'}
          </Button>
        </p>
      </div>
    );
  }
  const c = detail.data;
  const others = c.memberIds.filter((id) => id !== chat.meId);
  const title = conversationTitle(chat, { name: c.name, others });
  const partner = others.length === 1 && c.kind === 'dm' ? chat.users.get(others[0]!) : undefined;
  const status = partner ? [partner.statusEmoji, partner.statusText].filter(Boolean).join(' ') : '';
  const order = recordPath(c.record);
  const editLast = () => {
    const last = loaded.current.findLast((m) => m.authorId === chat.meId && m.kind === 'user' && !m.deletedAt);
    if (last) setEditing(last.id);
  };
  return (
    <>
      <section
        aria-label={title}
        className={cn('flex min-w-0 flex-1 flex-col', (thread || info) && (onClose ? 'hidden' : 'max-lg:hidden'))}
      >
        <PanelHeader
          actions={
            <>
              <HuddleButton conversation={c} />
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${c.memberIds.length} members`}
                title="Members"
                onClick={() => setPanel('info', info === 'members' ? null : 'members')}
              >
                <Users aria-hidden="true" /> {c.memberIds.length}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Details, pins and files"
                title="Details, pins and files"
                aria-pressed={info === 'about'}
                onClick={() => setPanel('info', info ? null : 'about')}
              >
                <Info aria-hidden="true" />
              </Button>
              {onClose ? (
                <Button variant="ghost" size="icon" aria-label="Close chat" title="Close chat" onClick={onClose}>
                  <X aria-hidden="true" />
                </Button>
              ) : null}
            </>
          }
        >
          {onClose ? null : (
            <Button asChild variant="ghost" size="icon" className="-ml-1 md:hidden">
              <Link to="/chat" aria-label="Back to conversations">
                <ChevronLeft aria-hidden="true" />
              </Link>
            </Button>
          )}
          <ConversationIcon conversation={{ ...c, others }} />
          <h1 className="shrink-0 truncate font-sans text-base font-semibold max-sm:shrink">{title}</h1>
          {conversation ? (
            <button
              type="button"
              aria-label={conversation.starred ? 'Remove from favourites' : 'Add to favourites'}
              aria-pressed={conversation.starred}
              className="shrink-0 rounded p-1 text-muted-foreground hover:text-primary"
              onClick={() => void attempt(chatService.setPrefs(channelId, { starred: !conversation.starred }))}
            >
              <Star
                className={cn('size-3.5', conversation.starred && 'fill-amber-400 text-amber-500')}
                aria-hidden="true"
              />
            </button>
          ) : null}
          {onClose || !order ? null : (
            <Link to={order} className="shrink-0 text-xs font-medium text-primary hover:underline">
              Open order
            </Link>
          )}
          <p className="hidden min-w-0 truncate text-xs text-muted-foreground sm:block">{c.topic ?? status}</p>
        </PanelHeader>
        <MessageList
          key={anchor ?? 'latest'}
          detail={c}
          anchor={anchor}
          openThread={openThread}
          editing={editing}
          setEditing={setEditing}
          onLoaded={onLoaded}
        />
        <div className="shrink-0 px-4 pb-1">
          {c.isArchived ? (
            <p className="mb-3 rounded-md border border-border bg-muted px-3 py-2.5 text-center text-sm text-muted-foreground">
              This channel is archived. It can still be read and searched.
            </p>
          ) : !canWriteIn(c) ? (
            <div className="mb-3 flex flex-wrap items-center justify-center gap-3 rounded-md border border-border bg-muted px-3 py-2 text-sm">
              You are looking at #{c.name}.
              <Button size="sm" onClick={() => void attempt(chatService.join(channelId))}>
                Join channel
              </Button>
            </div>
          ) : c.kind === 'dm' && others.length > 0 && others.every((id) => !chat.users.get(id)?.isActive) ? (
            <p className="mb-3 rounded-md border border-border bg-muted px-3 py-2.5 text-center text-sm text-muted-foreground">
              {title} no longer uses the chat.
            </p>
          ) : (
            <>
              <Composer
                key={channelId}
                channelId={channelId}
                label={`Message to ${title}`}
                placeholder={`Message ${c.kind === 'channel' ? '#' : ''}${title}`}
                memberIds={c.memberIds}
                onEditLast={editLast}
                onSend={async (message) => {
                  const sent = await chatService.send(channelId, message);
                  if (message.sendAt) return;
                  chat.receive(sent);
                  warnOutsiders(chat, sent.body, [...c.memberIds, ...sent.mentions]);
                  // Go to the message when an older part was on screen.
                  if (anchor) setParams((p) => (p.delete('m'), p), { replace: true });
                }}
              />
              <TypingLine place={channelId} />
            </>
          )}
        </div>
      </section>
      {thread ? <ThreadPanel key={thread} rootId={thread} detail={c} onClose={() => setPanel('thread', null)} /> : null}
      {info ? <DetailsPanel detail={c} tab={info} onTab={(t) => setPanel('info', t)} /> : null}
    </>
  );
}
