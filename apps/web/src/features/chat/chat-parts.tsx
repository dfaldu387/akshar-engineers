import { useMemo, useState, type ReactNode } from 'react';
import { BellOff, ClipboardList, FileBarChart, Hash, Lock, Users } from 'lucide-react';
import type { ChatConversation, ChatUser } from '@akshar/shared';
import { UserAvatar } from '../../components/common/user-avatar';
import { Input } from '../../components/ui/input';
import { daysBetween, shopDay, shopFormat, shopToday } from '../../lib/format';
import { cn } from '../../lib/utils';
import { useChat } from './chat-context';

const timeFormat = shopFormat({ hour: 'numeric', minute: '2-digit' });
const dayFormat = shopFormat({ weekday: 'long', day: 'numeric', month: 'long' });
const dayYearFormat = shopFormat({ day: 'numeric', month: 'long', year: 'numeric' });

export const clock = (iso: string) => timeFormat.format(new Date(iso));

export function dayLabel(iso: string): string {
  const date = new Date(iso);
  const [day, today] = [shopDay(date), shopToday()];
  const days = daysBetween(day, today);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days === -1) return 'Tomorrow';
  return (day.slice(0, 4) === today.slice(0, 4) ? dayFormat : dayYearFormat).format(date);
}

export const dayAndTime = (iso: string) => `${dayLabel(iso)}, ${clock(iso)}`;

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  return bytes < 1_048_576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1_048_576).toFixed(1)} MB`;
}

export function PresenceDot({ userId, className }: { userId: string; className?: string }) {
  const chat = useChat();
  const active = chat.presenceOf(userId) === 'active';
  const paused = Boolean(chat.users.get(userId)?.dndUntil);
  if (paused)
    return <BellOff aria-label="Notifications paused" className={cn('size-3 text-muted-foreground', className)} />;
  return (
    <span
      role="img"
      aria-label={active ? 'Online' : 'Away'}
      className={cn(
        'size-2 shrink-0 rounded-full border',
        active ? 'border-success bg-success' : 'border-muted-foreground bg-card',
        className,
      )}
    />
  );
}

export function Person({ user, size = 'sm' }: { user: ChatUser; size?: 'sm' | 'md' }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="relative shrink-0">
        <UserAvatar name={user.fullName} src={user.avatarUrl} size={size} />
        <PresenceDot userId={user.id} className="absolute -bottom-px -right-px ring-2 ring-card" />
      </span>
      <span className="min-w-0 truncate">
        <span className="font-medium">{user.fullName}</span>
        {user.statusEmoji ? (
          <span className="ml-1" title={user.statusText ?? undefined}>
            {user.statusEmoji}
          </span>
        ) : null}
        {user.jobTitle ? <span className="ml-1.5 text-xs text-muted-foreground">{user.jobTitle}</span> : null}
      </span>
    </span>
  );
}

export function ConversationIcon({
  conversation: c,
}: {
  conversation: Pick<ChatConversation, 'kind' | 'isPrivate' | 'record'> & { others: string[] };
}) {
  const chat = useChat();
  const style = 'size-3.5 shrink-0';
  if (c.record) {
    const Icon = c.record.type === 'day_end' ? FileBarChart : ClipboardList;
    return <Icon className={style} aria-hidden="true" />;
  }
  if (c.kind === 'channel') {
    return c.isPrivate ? (
      <Lock className={style} aria-label="Private channel" />
    ) : (
      <Hash className={style} aria-hidden="true" />
    );
  }
  if (c.others.length > 1) return <Users className={style} aria-hidden="true" />;
  return (
    <span className="flex w-3.5 shrink-0 justify-center">
      <PresenceDot userId={c.others[0] ?? chat.meId} />
    </span>
  );
}

/** A searchable list of colleagues to tick. */
export function PeoplePicker({
  value,
  onChange,
  exclude = [],
  max,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  exclude?: string[];
  max?: number;
}) {
  const { colleagues } = useChat();
  const [term, setTerm] = useState('');
  const list = useMemo(() => {
    const words = term.toLowerCase().split(/\s+/).filter(Boolean);
    return colleagues.filter((u) => {
      const text = `${u.fullName} ${u.jobTitle ?? ''} ${u.email}`.toLowerCase();
      return !exclude.includes(u.id) && words.every((w) => text.includes(w));
    });
  }, [colleagues, exclude, term]);
  return (
    <div className="space-y-2">
      <Input
        type="search"
        aria-label="Search people"
        placeholder="Name, job title or email"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          // Enter ticks the only match instead of sending the form half-way.
          e.preventDefault();
          if (list.length === 1 && !value.includes(list[0]!.id)) onChange([...value, list[0]!.id]);
        }}
      />
      <div className="h-52 overflow-y-auto rounded-md border border-border p-1">
        {list.map((u) => {
          const checked = value.includes(u.id);
          return (
            <label
              key={u.id}
              className="flex cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1.5 text-sm hover:bg-muted"
            >
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={checked}
                disabled={!checked && max !== undefined && value.length >= max}
                onChange={() => onChange(checked ? value.filter((id) => id !== u.id) : [...value, u.id])}
              />
              <Person user={u} />
            </label>
          );
        })}
        {list.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            {term ? 'Nobody matches' : 'There is nobody else to add'}
          </p>
        ) : null}
      </div>
      {value.length > 0 ? <p className="text-xs text-muted-foreground">{value.length} selected</p> : null}
    </div>
  );
}

/** Heading of a view or side panel. */
export function PanelHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {actions}
    </header>
  );
}
