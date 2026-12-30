import { useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AtSign,
  Bookmark,
  CalendarClock,
  ChevronDown,
  Compass,
  Headphones,
  MessagesSquare,
  Plus,
  Search,
  SquarePen,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { ChatConversation } from '@akshar/shared';
import { UserAvatar } from '../../components/common/user-avatar';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../hooks/use-auth';
import { cn } from '../../lib/utils';
import { chatService } from '../../services/chat.service';
import { attempt } from './chat-actions';
import { conversationTitle, useChat, waitingIn } from './chat-context';
import { NewChannelDialog, NewMessageDialog, PreferencesDialog } from './chat-dialogs';
import { ConversationIcon, PresenceDot } from './chat-parts';
import { useHuddle } from './huddle-context';

const ROW =
  'flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-0.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const rowState = ({ isActive }: { isActive: boolean }) =>
  cn(
    ROW,
    isActive
      ? 'bg-accent font-medium text-accent-foreground'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  );

const MAX_ORDERS = 8;

function Count({ n, quiet = false }: { n: number; quiet?: boolean }) {
  if (n === 0) return null;
  return (
    <span
      className={cn(
        'ml-auto flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold leading-none',
        quiet ? 'bg-muted text-muted-foreground' : 'bg-destructive text-destructive-foreground',
      )}
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}

function ConversationRow({ conversation: c }: { conversation: ChatConversation }) {
  const chat = useChat();
  const navigate = useNavigate();
  const huddle = useHuddle().huddleOf(c.id);
  const muted = c.notify === 'none';
  const bold = c.unread > 0 && !muted;
  const title = conversationTitle(chat, c);
  const partner = c.others.length === 1 ? chat.users.get(c.others[0]!) : undefined;
  return (
    <li className="group/row relative">
      <NavLink
        to={`/chat/${c.id}`}
        className={(s) => cn(rowState(s), bold && 'font-semibold text-foreground', muted && 'opacity-60')}
      >
        <ConversationIcon conversation={c} />
        <span className="truncate">{title}</span>
        {partner?.statusEmoji ? <span title={partner.statusText ?? undefined}>{partner.statusEmoji}</span> : null}
        {huddle ? (
          <span className="flex shrink-0 items-center gap-0.5 text-xs text-success">
            <Headphones className="size-3.5" aria-label="Huddle:" /> {huddle.members.length}
          </span>
        ) : null}
        {c.unread > 0 ? <span className="sr-only">{c.unread} unread</span> : null}
        <Count n={waitingIn(c)} />
      </NavLink>
      {(c.kind === 'dm' || c.record?.id) && c.unread === 0 ? (
        <button
          type="button"
          aria-label={`Remove ${title} from the list`}
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded bg-card p-0.5 text-muted-foreground opacity-0 hover:text-foreground focus-visible:opacity-100 group-hover/row:opacity-100"
          onClick={async () => {
            const open = window.location.pathname.endsWith(c.id);
            if ((await attempt(chatService.setPrefs(c.id, { hidden: true }))) && open) navigate('/chat');
          }}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </li>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="mt-3">
      <div className="flex h-7 items-center">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex flex-1 items-center gap-1 rounded px-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
        >
          <ChevronDown className={cn('size-3.5 transition-transform', !open && '-rotate-90')} aria-hidden="true" />
          {title}
        </button>
        {action}
      </div>
      {open ? <ul className="space-y-px">{children}</ul> : null}
    </section>
  );
}

/** The chats of orders, latest first. There can be hundreds, so only the busy ones are shown at once. */
function Orders({ list }: { list: ChatConversation[] }) {
  const { pathname } = useLocation();
  const [all, setAll] = useState(false);
  const sorted = [...list].sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));
  const shown = sorted.filter((c, i) => all || i < MAX_ORDERS || c.unread > 0 || pathname.endsWith(c.id));
  return (
    <Section title="Orders">
      {shown.map((c) => (
        <ConversationRow key={c.id} conversation={c} />
      ))}
      {all || shown.length < sorted.length ? (
        <li>
          <button type="button" className={rowState({ isActive: false })} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${sorted.length}`}
          </button>
        </li>
      ) : null}
    </Section>
  );
}

export function ChatSidebar({ className }: { className?: string }) {
  const chat = useChat();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [dialog, setDialog] = useState<'channel' | 'message' | 'me' | null>(null);
  const [term, setTerm] = useState(params.get('q') ?? '');
  const home = chat.home!;
  const me = chat.users.get(chat.meId);
  const list = home.conversations.filter((c) => !c.hidden);
  const starred = list.filter((c) => c.starred);
  const orders = list.filter((c) => !c.starred && c.record?.id);
  const channels = list.filter((c) => !c.starred && c.kind === 'channel' && !c.record?.id);
  const direct = list.filter((c) => !c.starred && c.kind === 'dm');
  const search = (e: FormEvent) => {
    e.preventDefault();
    if (term.trim()) navigate(`/chat/search?q=${encodeURIComponent(term.trim())}`);
  };
  const view = (to: string, label: string, Icon: LucideIcon, count = 0, quiet = false) => (
    <li>
      <NavLink to={`/chat/${to}`} className={rowState}>
        <Icon className="size-3.5 shrink-0" aria-hidden="true" /> {label} <Count n={count} quiet={quiet} />
      </NavLink>
    </li>
  );
  const add = (label: string, onClick: () => void) => (
    <Button
      variant="ghost"
      size="icon"
      className="size-6 text-muted-foreground"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Plus aria-hidden="true" />
    </Button>
  );
  return (
    <nav aria-label="Conversations" className={cn('flex shrink-0 flex-col border-r border-border bg-card', className)}>
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-3">
        <h1 className="font-heading text-base font-semibold">Team Chat</h1>
        <Button
          variant="ghost"
          size="icon"
          aria-label="New message"
          title="New message"
          onClick={() => setDialog('message')}
        >
          <SquarePen aria-hidden="true" />
        </Button>
      </div>
      <form role="search" onSubmit={search} className="relative mx-2 mt-2">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="Search messages and files"
          placeholder="Search messages"
          className="pl-8"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </form>
      <div className="flex-1 overflow-y-auto px-2 pb-3 pt-2">
        <ul className="space-y-px">
          {view('threads', 'Threads', MessagesSquare, home.unreadThreads)}
          {view('activity', 'Mentions & reactions', AtSign)}
          {view('later', 'Saved for later', Bookmark, home.dueReminders)}
          {home.scheduled > 0 ? view('scheduled', 'Scheduled', CalendarClock, home.scheduled, true) : null}
          {view('channels', 'All channels', Compass)}
        </ul>
        {starred.length > 0 ? (
          <Section title="Favourites">
            {starred.map((c) => (
              <ConversationRow key={c.id} conversation={c} />
            ))}
          </Section>
        ) : null}
        <Section
          title="Channels"
          action={can('chat.create') ? add('New channel', () => setDialog('channel')) : undefined}
        >
          {channels.map((c) => (
            <ConversationRow key={c.id} conversation={c} />
          ))}
        </Section>
        {orders.length > 0 ? <Orders list={orders} /> : null}
        <Section title="Direct messages" action={add('New direct message', () => setDialog('message'))}>
          {direct.map((c) => (
            <ConversationRow key={c.id} conversation={c} />
          ))}
          {direct.length === 0 ? (
            <li className="px-2 py-1 text-xs text-muted-foreground">Use + to write to a colleague</li>
          ) : null}
        </Section>
      </div>
      {me ? (
        <button
          type="button"
          onClick={() => setDialog('me')}
          className="flex items-center gap-2 border-t border-border px-3 py-2 text-left text-sm hover:bg-muted"
        >
          <span className="relative">
            <UserAvatar name={me.fullName} src={me.avatarUrl} size="sm" />
            <PresenceDot userId={me.id} className="absolute -bottom-px -right-px ring-2 ring-card" />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">Status and notifications</span>
            <span className="block truncate text-xs text-muted-foreground">
              {[me.statusEmoji, me.statusText].filter(Boolean).join(' ') || 'Set a status'}
            </span>
          </span>
        </button>
      ) : null}
      {dialog === 'channel' ? <NewChannelDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'message' ? <NewMessageDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'me' ? <PreferencesDialog onClose={() => setDialog(null)} /> : null}
    </nav>
  );
}
