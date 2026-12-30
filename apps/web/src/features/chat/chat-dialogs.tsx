import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, MessageSquare, Phone } from 'lucide-react';
import { toast } from 'sonner';
import {
  CHAT_MAX_GROUP,
  chatChannelSchema,
  chatChannelUpdateSchema,
  type ChatConversationDetail,
  type ChatMessage,
} from '@akshar/shared';
import { FormDialog } from '../../components/common/form-dialog';
import { UserAvatar } from '../../components/common/user-avatar';
import { Button } from '../../components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader } from '../../components/ui/dialog';
import { Input, Select, Textarea } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import { ApiError } from '../../lib/api';
import { addDays, shopMoment, shopToday } from '../../lib/format';
import { chatService } from '../../services/chat.service';
import { attempt, useChatActions } from './chat-actions';
import { authorOf, conversationTitle, messagePath, useChat } from './chat-context';
import { ConversationIcon, dayAndTime, PeoplePicker } from './chat-parts';
import { chatSettings, playSound, useChatSettings } from './chat-settings';
import { plainText } from './chat-text';
import { EmojiPicker } from './emoji-picker';

/** Sends a small form, keeping the reason on screen when it is refused. */
function useSubmit(send: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    // The dialog sits inside other forms in React's tree.
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      await send();
    } catch (err) {
      const detail = err instanceof ApiError ? err.details?.[0]?.message : undefined;
      setError(detail ?? (err as Error).message);
      setBusy(false);
    }
  };
  return { isSubmitting: busy, formError: error, onSubmit };
}

/** First problem in the input, as an error that `useSubmit` shows. */
function checked<T>(
  result: { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } },
): T {
  if (!result.success) throw new Error(result.error.issues[0]?.message);
  return result.data;
}

function Field({ label, hint, children, id }: { label: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function NewChannelDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const form = useSubmit(async () => {
    const input = checked(chatChannelSchema.safeParse({ name, description, isPrivate, memberIds }));
    const channel = await chatService.createChannel(input);
    onClose();
    navigate(`/chat/${channel.id}`);
  });
  return (
    <FormDialog open onOpenChange={onClose} title="New channel" submitLabel="Create channel" {...form}>
      <div className="space-y-4">
        <Field id="chat-name" label="Name" hint="For example dispatch, purchase or machine-breakdowns">
          <Input id="chat-name" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field id="chat-description" label="What is it for? (optional)">
          <Input
            id="chat-description"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <label className="flex items-start gap-3 text-sm">
          <Switch checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} className="mt-0.5" />
          <span>
            <span className="font-medium">Private</span>
            <span className="block text-xs text-muted-foreground">
              {isPrivate
                ? 'Only the people you add can find it or read it. This cannot be changed later.'
                : 'Everyone who uses the chat can find it and join.'}
            </span>
          </span>
        </label>
        <div className="space-y-1">
          <Label>Add people (optional)</Label>
          <PeoplePicker value={memberIds} onChange={setMemberIds} />
        </div>
      </div>
    </FormDialog>
  );
}

export function NewMessageDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const form = useSubmit(async () => {
    if (memberIds.length === 0) throw new Error('Choose someone to write to');
    const c = await chatService.openDirect(memberIds);
    onClose();
    navigate(`/chat/${c.id}`);
  });
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title="New message"
      description={`Choose one person, or up to ${CHAT_MAX_GROUP - 1} for a group`}
      submitLabel="Open conversation"
      {...form}
    >
      <PeoplePicker value={memberIds} onChange={setMemberIds} max={CHAT_MAX_GROUP - 1} />
    </FormDialog>
  );
}

export function AddPeopleDialog({ channel, onClose }: { channel: ChatConversationDetail; onClose: () => void }) {
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const form = useSubmit(async () => {
    if (memberIds.length === 0) throw new Error('Choose someone to add');
    await chatService.addMembers(channel.id, memberIds);
    onClose();
  });
  return (
    <FormDialog open onOpenChange={onClose} title={`Add people to #${channel.name}`} submitLabel="Add" {...form}>
      <PeoplePicker value={memberIds} onChange={setMemberIds} exclude={channel.memberIds} />
      {channel.isPrivate ? (
        <p className="mt-2 text-xs text-muted-foreground">They will also see everything written here so far.</p>
      ) : null}
    </FormDialog>
  );
}

export function EditChannelDialog({
  channel,
  canRename,
  onClose,
}: {
  channel: ChatConversationDetail;
  canRename: boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState(channel.name ?? '');
  const [topic, setTopic] = useState(channel.topic ?? '');
  const [description, setDescription] = useState(channel.description ?? '');
  const form = useSubmit(async () => {
    const input = checked(chatChannelUpdateSchema.safeParse({ ...(canRename ? { name } : {}), topic, description }));
    await chatService.updateChannel(channel.id, input);
    onClose();
  });
  return (
    <FormDialog open onOpenChange={onClose} title="Channel details" submitLabel="Save changes" {...form}>
      <div className="space-y-4">
        {canRename ? (
          <Field id="chat-name" label="Name">
            <Input id="chat-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        ) : null}
        <Field id="chat-topic" label="Topic" hint="Shown at the top of the channel, for what is going on now">
          <Input id="chat-topic" maxLength={250} value={topic} onChange={(e) => setTopic(e.target.value)} />
        </Field>
        <Field id="chat-description" label="Description">
          <Textarea
            id="chat-description"
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
    </FormDialog>
  );
}

const inMinutes = (n: number) => new Date(Date.now() + n * 60_000);
const atHour = (day: string, hour: number) => shopMoment(day, `${String(hour).padStart(2, '0')}:00`);
const tomorrowAt = (hour: number) => atHour(addDays(shopToday(), 1), hour);
const endOfToday = () => shopMoment(shopToday(), '23:59');
function nextMonday(hour: number): Date {
  const today = shopToday();
  return atHour(addDays(today, (8 - new Date(today).getUTCDay()) % 7 || 7), hour);
}

/** Common times as buttons, or an exact one. */
function TimeDialog({
  title,
  choices,
  submitLabel,
  onPick,
  onClose,
}: {
  title: string;
  choices: Array<{ label: string; at: Date }>;
  submitLabel: string;
  onPick: (iso: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [custom, setCustom] = useState('');
  const pick = async (at: Date) => {
    if (Number.isNaN(at.getTime())) throw new Error('Choose a date and time');
    if (at.getTime() <= Date.now()) throw new Error('Choose a time in the future');
    await onPick(at.toISOString());
    onClose();
  };
  const form = useSubmit(() => pick(shopMoment(custom.slice(0, 10), custom.slice(11, 16))));
  return (
    <FormDialog open onOpenChange={onClose} title={title} submitLabel={submitLabel} size="sm" {...form}>
      <div className="space-y-3">
        <div className="grid gap-1.5">
          {choices.map((c) => (
            <Button
              key={c.label}
              variant="outline"
              className="justify-between"
              disabled={form.isSubmitting}
              onClick={() => void attempt(pick(c.at))}
              type="button"
            >
              {c.label}
              <span className="text-xs font-normal text-muted-foreground">{dayAndTime(c.at.toISOString())}</span>
            </Button>
          ))}
        </div>
        <Field id="chat-time" label="Or choose a time (IST)">
          <Input id="chat-time" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} />
        </Field>
      </div>
    </FormDialog>
  );
}

export function RemindDialog({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  return (
    <TimeDialog
      title="Remind me about this message"
      submitLabel="Set reminder"
      choices={[
        { label: 'In 20 minutes', at: inMinutes(20) },
        { label: 'In 1 hour', at: inMinutes(60) },
        { label: 'In 3 hours', at: inMinutes(180) },
        { label: 'Tomorrow morning', at: tomorrowAt(9) },
        { label: 'Next Monday', at: nextMonday(9) },
      ]}
      onPick={async (at) => {
        await chatService.save(message.id, true, at);
        toast.success(`You will be reminded: ${dayAndTime(at)}`);
      }}
      onClose={onClose}
    />
  );
}

export function ScheduleDialog({
  onPick,
  onClose,
}: {
  onPick: (iso: string) => Promise<unknown>;
  onClose: () => void;
}) {
  return (
    <TimeDialog
      title="Send later"
      submitLabel="Schedule message"
      choices={[
        { label: 'In 1 hour', at: inMinutes(60) },
        { label: 'Tomorrow morning', at: tomorrowAt(9) },
        { label: 'Next Monday', at: nextMonday(9) },
      ]}
      onPick={onPick}
      onClose={onClose}
    />
  );
}

export function ForwardDialog({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const chat = useChat();
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const targets = (chat.home?.conversations ?? []).filter((c) => c.id !== message.channelId);
  const form = useSubmit(async () => {
    if (!target) throw new Error('Choose where to send it');
    const text = plainText(message.body, chat.labels).slice(0, 1500);
    const files = message.files.map((f) => `📎 ${f.name}`);
    const quote = [text, ...files].filter(Boolean).map((line) => `> ${line}`);
    const source = `${window.location.origin}${messagePath(message)}`;
    // Someone outside the source conversation can read the quote, but the link only opens for its members.
    const body = [note.trim(), `*${authorOf(chat, message)}* wrote:`, ...quote, source].filter(Boolean).join('\n');
    await chatService.send(target, { body });
    toast.success('Message forwarded');
    onClose();
  });
  return (
    <FormDialog open onOpenChange={onClose} title="Forward message" submitLabel="Forward" {...form}>
      <div className="space-y-4">
        <Field id="chat-target" label="To">
          <Select id="chat-target" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose a conversation</option>
            {targets.map((c) => (
              <option key={c.id} value={c.id}>
                {c.kind === 'channel' ? '#' : ''}
                {conversationTitle(chat, c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="chat-note" label="Add a note (optional)">
          <Input id="chat-note" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="line-clamp-4 border-l-4 border-border pl-3 text-sm text-muted-foreground">
          {plainText(message.body, chat.labels) || message.files.map((f) => f.name).join(', ')}
        </p>
      </div>
    </FormDialog>
  );
}

export function ProfileCard({ userId, onClose }: { userId: string; onClose: () => void }) {
  const chat = useChat();
  const { openDirect } = useChatActions();
  const user = chat.users.get(userId);
  if (!user) return null;
  const status = [user.statusEmoji, user.statusText].filter(Boolean).join(' ');
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="sm">
        <DialogHeader title={user.fullName} />
        <DialogBody>
          <div className="flex items-center gap-4">
            <UserAvatar name={user.fullName} src={user.avatarUrl} size="lg" />
            <div className="min-w-0 space-y-0.5 text-sm">
              {user.jobTitle ? <p>{user.jobTitle}</p> : null}
              <p className="text-muted-foreground">
                {user.isActive
                  ? chat.presenceOf(user.id) === 'active'
                    ? 'Online'
                    : 'Away'
                  : 'No longer uses the chat'}
                {user.dndUntil ? `, notifications paused until ${dayAndTime(user.dndUntil)}` : ''}
              </p>
              {status ? <p>{status}</p> : null}
            </div>
          </div>
          <div className="mt-4 space-y-1.5 text-sm">
            <a href={`mailto:${user.email}`} className="flex items-center gap-2 break-all hover:text-primary">
              <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> {user.email}
            </a>
            {user.phone ? (
              <a href={`tel:${user.phone}`} className="flex items-center gap-2 hover:text-primary">
                <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> {user.phone}
              </a>
            ) : null}
          </div>
          {user.isActive ? (
            <Button
              className="mt-4 w-full"
              onClick={() => {
                onClose();
                void openDirect(user.id === chat.meId ? [] : [user.id]);
              }}
            >
              <MessageSquare aria-hidden="true" />
              {user.id === chat.meId ? 'Notes to yourself' : 'Message'}
            </Button>
          ) : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

const STATUSES = [
  { emoji: '📅', text: 'In a meeting', until: () => inMinutes(60) },
  { emoji: '🏭', text: 'On the shop floor', until: () => inMinutes(120) },
  { emoji: '🍽️', text: 'At lunch', until: () => inMinutes(45) },
  { emoji: '🚗', text: 'Travelling', until: endOfToday },
  { emoji: '🌴', text: 'On leave', until: () => null },
];

/** The reader's own status, availability and notification choices. */
export function PreferencesDialog({ onClose }: { onClose: () => void }) {
  const chat = useChat();
  const settings = useChatSettings();
  const me = chat.users.get(chat.meId);
  const [emoji, setEmoji] = useState(me?.statusEmoji ?? '');
  const [text, setText] = useState(me?.statusText ?? '');
  const [until, setUntil] = useState<Date | null | undefined>(undefined);
  const [permission, setPermission] = useState(
    typeof Notification === 'undefined' ? 'denied' : Notification.permission,
  );
  const form = useSubmit(async () => {
    const hasStatus = Boolean(emoji || text.trim());
    await chatService.setProfile({
      statusEmoji: hasStatus ? emoji || '💬' : null,
      statusText: text,
      // Left alone unless a ready-made status with its own time was chosen, or the status was cleared.
      ...(until === undefined && hasStatus ? {} : { statusUntil: until?.toISOString() ?? null }),
    });
    onClose();
  });
  const setDnd = (at: Date | null) => attempt(chatService.setProfile({ dndUntil: at?.toISOString() ?? null }));
  return (
    <FormDialog open onOpenChange={onClose} title="Status and notifications" submitLabel="Save status" {...form}>
      <div className="space-y-5">
        <section className="space-y-2">
          <Label htmlFor="chat-status">Status</Label>
          <div className="flex gap-2">
            <EmojiPicker
              onPick={(e) => {
                setEmoji(e);
                setUntil(null);
              }}
            >
              <Button type="button" variant="outline" size="icon" aria-label="Choose a status emoji">
                {emoji || '🙂'}
              </Button>
            </EmojiPicker>
            <Input
              id="chat-status"
              placeholder="What are you doing?"
              maxLength={100}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setUntil(null);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              disabled={!emoji && !text}
              onClick={() => {
                setEmoji('');
                setText('');
                setUntil(null);
              }}
            >
              Clear
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <Button
                key={s.text}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setEmoji(s.emoji);
                  setText(s.text);
                  setUntil(s.until());
                }}
              >
                {s.emoji} {s.text}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {until ? `Clears itself: ${dayAndTime(until.toISOString())}` : 'Stays until you clear it'}
          </p>
        </section>
        <label className="flex items-center justify-between gap-3 border-t border-border pt-4 text-sm">
          <span className="font-medium">Show me as away</span>
          <Switch
            checked={chat.home?.isAway ?? false}
            onChange={(e) => void attempt(chatService.setProfile({ isAway: e.target.checked }))}
          />
        </label>
        <section className="space-y-2 border-t border-border pt-4">
          <p className="text-sm font-medium">
            {me?.dndUntil ? `Notifications are paused until ${dayAndTime(me.dndUntil)}` : 'Pause notifications'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {me?.dndUntil ? (
              <Button type="button" size="sm" onClick={() => void setDnd(null)}>
                Turn back on
              </Button>
            ) : (
              [
                { label: '30 minutes', at: () => inMinutes(30) },
                { label: '1 hour', at: () => inMinutes(60) },
                { label: '4 hours', at: () => inMinutes(240) },
                { label: 'Until tomorrow', at: () => tomorrowAt(9) },
              ].map((c) => (
                <Button key={c.label} type="button" size="sm" variant="outline" onClick={() => void setDnd(c.at())}>
                  {c.label}
                </Button>
              ))
            )}
          </div>
        </section>
        <section className="space-y-3 border-t border-border pt-4 text-sm">
          <p className="font-medium">On this computer</p>
          <label className="flex items-center justify-between gap-3">
            Play a sound
            <Switch
              checked={settings.sound}
              onChange={(e) => {
                chatSettings.set({ sound: e.target.checked });
                if (e.target.checked) playSound();
              }}
            />
          </label>
          <div className="flex items-center justify-between gap-3">
            <span>
              Desktop notifications
              {permission === 'denied' ? (
                <span className="block text-xs text-muted-foreground">
                  Blocked by the browser. Allow notifications for this site in its settings.
                </span>
              ) : null}
            </span>
            {permission === 'default' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void Notification.requestPermission().then(setPermission)}
              >
                Turn on
              </Button>
            ) : (
              <Switch
                aria-label="Desktop notifications"
                disabled={permission === 'denied'}
                checked={permission === 'granted' && settings.desktop}
                onChange={(e) => chatSettings.set({ desktop: e.target.checked })}
              />
            )}
          </div>
        </section>
      </div>
    </FormDialog>
  );
}

/** Ctrl+K: jump to a conversation or person by typing part of the name. */
export function QuickSwitcher({ onClose }: { onClose: () => void }) {
  const chat = useChat();
  const navigate = useNavigate();
  const { openDirect } = useChatActions();
  const [term, setTerm] = useState('');
  const [at, setAt] = useState(0);
  const words = term.toLowerCase().split(/\s+/).filter(Boolean);
  const conversations = (chat.home?.conversations ?? []).map((c) => ({
    key: c.id,
    label: conversationTitle(chat, c),
    icon: <ConversationIcon conversation={c} />,
    open: () => navigate(`/chat/${c.id}`),
    order: -(c.unread + c.mentions * 10),
  }));
  const known = new Set(
    (chat.home?.conversations ?? []).filter((c) => c.kind === 'dm' && c.others.length === 1).map((c) => c.others[0]),
  );
  const people = chat.colleagues
    .filter((u) => !known.has(u.id))
    .map((u) => ({
      key: u.id,
      label: u.fullName,
      icon: <ConversationIcon conversation={{ kind: 'dm', isPrivate: true, record: null, others: [u.id] }} />,
      open: () => void openDirect([u.id]),
      order: 1,
    }));
  const list = [...conversations, ...people]
    .filter((x) => words.every((w) => x.label.toLowerCase().includes(w)))
    .sort((a, b) => a.order - b.order)
    .slice(0, 10);
  const go = (i: number) => {
    const item = list[i];
    if (!item) return;
    onClose();
    item.open();
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader title="Jump to" />
        <DialogBody className="space-y-2">
          <Input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="chat-jump-list"
            aria-label="Channel or person"
            placeholder="Channel or person"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (step) {
                e.preventDefault();
                if (list.length > 0) setAt((at + step + list.length) % list.length);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                go(at);
              }
            }}
          />
          <ul id="chat-jump-list" role="listbox" aria-label="Matches" className="min-h-40">
            {list.map((x, i) => (
              <li key={x.key} role="option" aria-selected={i === at}>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => go(i)}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm ${i === at ? 'bg-accent text-accent-foreground' : ''}`}
                >
                  {x.icon}
                  <span className="truncate">{x.label}</span>
                </button>
              </li>
            ))}
            {list.length === 0 ? (
              <li className="py-8 text-center text-sm text-muted-foreground">Nothing matches</li>
            ) : null}
          </ul>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
