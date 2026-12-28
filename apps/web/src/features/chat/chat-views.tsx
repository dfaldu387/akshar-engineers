import { useState, type ReactNode } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AtSign,
  Bookmark,
  CalendarClock,
  ChevronLeft,
  Compass,
  Hash,
  Lock,
  MessagesSquare,
  Search,
  type LucideIcon,
} from 'lucide-react';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/common/state-views';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Input, Select } from '../../components/ui/input';
import { useAuth } from '../../hooks/use-auth';
import { chatService, type ChatSearch } from '../../services/chat.service';
import { attempt, useChatActions } from './chat-actions';
import { conversationTitle, messagePath, useChat } from './chat-context';
import { NewChannelDialog } from './chat-dialogs';
import { dayAndTime, PanelHeader } from './chat-parts';
import { MessageCard } from './message-item';
import { MessageText } from './message-text';

function View({
  title,
  icon: Icon,
  actions,
  children,
}: {
  title: string;
  icon: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-1 flex-col">
      <PanelHeader actions={actions}>
        <Button asChild variant="ghost" size="icon" className="-ml-1 md:hidden">
          <Link to="/chat" aria-label="Back to conversations">
            <ChevronLeft aria-hidden="true" />
          </Link>
        </Button>
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
        <h1 className="truncate font-sans text-base font-semibold">{title}</h1>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </section>
  );
}

function List<T>({
  query,
  empty,
  children,
}: {
  query: UseQueryResult<T[]>;
  empty: ReactNode;
  children: (item: T) => ReactNode;
}) {
  if (query.isPending) return <LoadingSkeleton rows={5} />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => query.refetch()} />;
  return query.data.length > 0 ? query.data.map(children) : empty;
}

function useList<T>(name: string, load: () => Promise<T[]>) {
  return useQuery({ queryKey: ['chat', 'list', name], queryFn: load, staleTime: 0 });
}

export function ThreadsView() {
  const query = useList('threads', chatService.threads);
  return (
    <View title="Threads" icon={MessagesSquare}>
      <List
        query={query}
        empty={
          <EmptyState
            icon={MessagesSquare}
            title="No threads yet"
            description="Threads you start, answer or are mentioned in are listed here."
          />
        }
      >
        {(t) => (
          <MessageCard
            key={t.root.id}
            message={t.root}
            note={t.unread > 0 ? <Badge tone="danger">{t.unread} new</Badge> : null}
            actions={
              <Button asChild size="sm" variant={t.unread > 0 ? 'default' : 'outline'}>
                <Link to={`${messagePath(t.root)}&thread=${t.root.id}`}>
                  {t.root.replyCount} {t.root.replyCount === 1 ? 'reply' : 'replies'}
                </Link>
              </Button>
            }
          />
        )}
      </List>
    </View>
  );
}

export function ActivityView() {
  const chat = useChat();
  const query = useList('activity', chatService.activity);
  return (
    <View title="Mentions & reactions" icon={AtSign}>
      <List
        query={query}
        empty={
          <EmptyState
            icon={AtSign}
            title="Nothing here yet"
            description="You will see when someone mentions you or reacts to your messages."
          />
        }
      >
        {(a) => (
          <MessageCard
            key={`${a.type}${a.message.id}${a.userId}${a.emoji}`}
            message={a.message}
            note={
              <span className="font-medium text-foreground">
                {chat.nameOf(a.userId)} {a.type === 'mention' ? 'mentioned you' : `reacted ${a.emoji}`}
              </span>
            }
          />
        )}
      </List>
    </View>
  );
}

export function LaterView() {
  const { remind } = useChatActions();
  const query = useList('saved', chatService.saved);
  return (
    <View title="Saved for later" icon={Bookmark}>
      <List
        query={query}
        empty={
          <EmptyState
            icon={Bookmark}
            title="Nothing saved"
            description="Save a message, or ask to be reminded of it, from the buttons that appear on the message."
          />
        }
      >
        {(s) => {
          const due = s.remindAt !== null && new Date(s.remindAt) <= new Date();
          return (
            <MessageCard
              key={s.message.id}
              message={s.message}
              note={
                s.remindAt ? (
                  <Badge tone={due ? 'danger' : 'neutral'}>
                    {due ? 'Reminder' : 'Reminder set'}: {dayAndTime(s.remindAt)}
                  </Badge>
                ) : null
              }
              actions={
                <>
                  <Button size="sm" variant="outline" onClick={() => remind(s.message)}>
                    {s.remindAt ? 'Change reminder' : 'Remind me'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void attempt(chatService.save(s.message.id, false))}>
                    Done
                  </Button>
                </>
              }
            />
          );
        }}
      </List>
    </View>
  );
}

export function ScheduledView() {
  const chat = useChat();
  const query = useList('scheduled', chatService.scheduled);
  return (
    <View title="Scheduled messages" icon={CalendarClock}>
      <List
        query={query}
        empty={
          <EmptyState
            icon={CalendarClock}
            title="Nothing scheduled"
            description="Use the clock beside the send button to send a message later."
          />
        }
      >
        {(s) => {
          const c = chat.conversation(s.channelId);
          return (
            <article key={s.id} className="border-b border-border px-4 py-3">
              <p className="mb-1 text-xs text-muted-foreground">
                {c
                  ? `To ${c.kind === 'channel' ? '#' : ''}${conversationTitle(chat, c)}`
                  : 'To an archived conversation'}
                {s.parentId ? ', in a thread' : ''} · {dayAndTime(s.sendAt)}
              </p>
              {s.error ? (
                <p role="alert" className="mb-1 text-sm font-medium text-destructive">
                  Not sent: {s.error}
                </p>
              ) : null}
              <MessageText body={s.body} />
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => void attempt(chatService.cancelScheduled(s.id), 'Scheduled message removed')}
              >
                {s.error ? 'Remove' : 'Cancel message'}
              </Button>
            </article>
          );
        }}
      </List>
    </View>
  );
}

export function ChannelsView() {
  const { can } = useAuth();
  const [creating, setCreating] = useState(false);
  const [term, setTerm] = useState('');
  const query = useList('channels', chatService.channels);
  const t = term.trim().toLowerCase().replace(/^#/, '');
  const shown = {
    ...query,
    data: query.data?.filter((c) => `${c.name} ${c.description ?? ''}`.toLowerCase().includes(t)),
  } as typeof query;
  return (
    <View
      title="All channels"
      icon={Compass}
      actions={
        can('chat.create') ? (
          <Button size="sm" onClick={() => setCreating(true)}>
            New channel
          </Button>
        ) : null
      }
    >
      <div className="border-b border-border p-3">
        <Input
          type="search"
          aria-label="Find a channel"
          placeholder="Find a channel"
          className="max-w-sm"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </div>
      <List query={shown} empty={<EmptyState icon={Hash} title="No channel matches" />}>
        {(c) => (
          <div key={c.id} className="flex items-center gap-3 border-b border-border px-4 py-2.5">
            {c.isPrivate ? (
              <Lock className="size-4 shrink-0" aria-label="Private" />
            ) : (
              <Hash className="size-4 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0 flex-1">
              <Link to={`/chat/${c.id}`} className="font-medium hover:text-primary hover:underline">
                {c.name}
              </Link>{' '}
              {c.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
              <p className="truncate text-xs text-muted-foreground">
                {c.memberCount} {c.memberCount === 1 ? 'member' : 'members'}
                {c.description ? ` · ${c.description}` : ''}
              </p>
            </div>
            {c.isMember ? (
              <span className="text-xs text-muted-foreground">Joined</span>
            ) : c.isArchived ? null : (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Join ${c.name}`}
                onClick={async () => {
                  if (await attempt(chatService.join(c.id), `You joined #${c.name}`)) void query.refetch();
                }}
              >
                Join
              </Button>
            )}
          </div>
        )}
      </List>
      {creating ? <NewChannelDialog onClose={() => setCreating(false)} /> : null}
    </View>
  );
}

export function SearchView() {
  const chat = useChat();
  const [params, setParams] = useSearchParams();
  const get = (name: string) => params.get(name) ?? '';
  const set = (name: string, value: string) =>
    setParams(
      (p) => {
        if (value) p.set(name, value);
        else p.delete(name);
        return p;
      },
      { replace: true },
    );
  const search: ChatSearch = {
    q: get('q'),
    from: get('from') || undefined,
    channelId: get('in') || undefined,
    hasFile: get('files') === 'true' ? true : undefined,
    since: get('since') || undefined,
    until: get('until') || undefined,
  };
  const active = Object.values(search).some(Boolean);
  const query = useQuery({
    queryKey: ['chat', 'search', search],
    queryFn: () => chatService.search(search),
    enabled: active,
    staleTime: 0,
  });
  return (
    <View title={search.q ? `Search: ${search.q}` : 'Search'} icon={Search}>
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        <div className="w-40">
          <Select aria-label="From" value={get('from')} onChange={(e) => set('from', e.target.value)}>
            <option value="">From anyone</option>
            {[...chat.users.values()].map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-52">
          <Select aria-label="In" value={get('in')} onChange={(e) => set('in', e.target.value)}>
            <option value="">In any conversation</option>
            {chat.home!.conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.kind === 'channel' ? '#' : ''}
                {conversationTitle(chat, c)}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-36">
          <Input
            type="date"
            aria-label="From date"
            value={get('since')}
            onChange={(e) => set('since', e.target.value)}
          />
        </div>
        <div className="w-36">
          <Input type="date" aria-label="To date" value={get('until')} onChange={(e) => set('until', e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={get('files') === 'true'}
            onChange={(e) => set('files', e.target.checked ? 'true' : '')}
          />
          With files
        </label>
      </div>
      {active ? (
        <List
          query={query}
          empty={
            <EmptyState icon={Search} title="No message matches" description="Try fewer words, or another filter." />
          }
        >
          {(m) => <MessageCard key={m.id} message={m} />}
        </List>
      ) : (
        <EmptyState icon={Search} title="Search messages and files" description="In every conversation you can read." />
      )}
    </View>
  );
}
