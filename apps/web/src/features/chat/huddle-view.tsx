import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Hand,
  Headphones,
  Maximize2,
  Mic,
  MicOff,
  MonitorUp,
  MonitorX,
  PhoneOff,
  Settings2,
  SmilePlus,
  UserPlus,
  Video,
  VideoOff,
} from 'lucide-react';
import { CHAT_MAX_HUDDLE, type ChatHuddleMember } from '@akshar/shared';
import { UserAvatar } from '../../components/common/user-avatar';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogHeader } from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Tooltip } from '../../components/ui/tooltip';
import { cn } from '../../lib/utils';
import { useQuery } from '@tanstack/react-query';
import { chatService } from '../../services/chat.service';
import { attempt } from './chat-actions';
import { conversationTitle, useChat } from './chat-context';
import { PresenceDot } from './chat-parts';
import { QUICK_REACTIONS } from './emoji-data';
import { canShareScreen, type CallState, type DeviceKind } from './huddle-call';
import { useHuddle } from './huddle-context';

const REACTIONS = [...new Set([...QUICK_REACTIONS, '👏', '😂', '❤️', '🎉'])];

function useTitle(channelId: string): string {
  const chat = useChat();
  const c = chat.conversation(channelId);
  if (!c) return 'Huddle';
  return `${c.kind === 'channel' ? '#' : ''}${conversationTitle(chat, c)}`;
}

function Timer({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const text = `${s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}`;
  return <span className="tabular-nums">{text}</span>;
}

function Control({
  label,
  on,
  alert = false,
  onClick,
  className,
  children,
}: {
  label: string;
  /** Leave out for buttons that do something once. */
  on?: boolean;
  alert?: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} side="bottom">
      <Button
        variant="outline"
        size="icon"
        aria-label={label}
        aria-pressed={on}
        className={cn(
          on && 'border-primary/40 bg-accent text-accent-foreground',
          alert && 'border-destructive/40 text-destructive',
          className,
        )}
        onClick={onClick}
      >
        {children}
      </Button>
    </Tooltip>
  );
}

function DeviceMenu({ state }: { state: CallState }) {
  const { call } = useHuddle();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const groups: [DeviceKind, MediaDeviceKind, string][] = [
    ['microphone', 'audioinput', 'Microphone'],
    ['speaker', 'audiooutput', 'Speaker'],
    ['camera', 'videoinput', 'Camera'],
  ];
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) void navigator.mediaDevices.enumerateDevices().then(setDevices, () => undefined);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="Microphone, speaker and camera" title="Devices">
          <Settings2 aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-72 overflow-y-auto">
        {groups.map(([kind, type, title], i) => {
          // Names stay empty until the browser may use a device of this sort.
          const list = devices.filter((d) => d.kind === type && d.deviceId);
          const chosen = list.some((d) => d.deviceId === state.devices[kind])
            ? state.devices[kind]
            : (list.find((d) => d.deviceId === 'default') ?? list[0])?.deviceId;
          return (
            <div key={kind}>
              {i > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuLabel>{title}</DropdownMenuLabel>
              {list.map((d, n) => (
                <DropdownMenuItem key={d.deviceId} onSelect={() => call?.setDevice(kind, d.deviceId)}>
                  <span className={cn('truncate', d.deviceId === chosen && 'font-semibold text-primary')}>
                    {d.label || `${title} ${n + 1}`}
                    {d.deviceId === chosen ? <span className="sr-only"> (in use)</span> : null}
                  </span>
                </DropdownMenuItem>
              ))}
              {list.length === 0 ? (
                <p className="px-2 pb-1.5 text-xs text-muted-foreground">
                  {kind === 'camera' ? 'Turn the camera on once to choose' : 'Chosen by your computer'}
                </p>
              ) : null}
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ReactionMenu({ channelId }: { channelId: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" aria-label="React" title="React">
          <SmilePlus aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="flex min-w-0 flex-wrap gap-0.5">
        {REACTIONS.map((emoji) => (
          <DropdownMenuItem
            key={emoji}
            aria-label={`React with ${emoji}`}
            className="justify-center px-1.5 text-lg"
            onSelect={() => void attempt(chatService.reactHuddle(channelId, emoji))}
          >
            {emoji}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** `compact` leaves out on phones what is also in the large view. */
function Controls({ state, compact = false }: { state: CallState; compact?: boolean }) {
  const { call, leave } = useHuddle();
  const { mine } = state;
  const extra = compact ? 'hidden md:contents' : 'contents';
  return (
    <>
      <Control
        label={mine.muted ? 'Unmute (Ctrl+Shift+Space)' : 'Mute (Ctrl+Shift+Space)'}
        alert={mine.muted}
        onClick={() => void call?.setMuted(!mine.muted)}
      >
        {mine.muted ? <MicOff aria-hidden="true" /> : <Mic aria-hidden="true" />}
      </Control>
      <span className={extra}>
        <Control
          label={mine.camera ? 'Turn camera off' : 'Turn camera on'}
          on={mine.camera}
          onClick={() => void call?.setCamera(!mine.camera)}
        >
          {mine.camera ? <Video aria-hidden="true" /> : <VideoOff aria-hidden="true" />}
        </Control>
        {canShareScreen() ? (
          <Control
            label={mine.sharing ? 'Stop sharing' : 'Share your screen'}
            on={mine.sharing}
            onClick={() => void call?.setSharing(!mine.sharing)}
          >
            {mine.sharing ? <MonitorX aria-hidden="true" /> : <MonitorUp aria-hidden="true" />}
          </Control>
        ) : null}
        <ReactionMenu channelId={state.channelId} />
        <Control
          label={mine.handRaised ? 'Lower your hand' : 'Raise your hand'}
          on={mine.handRaised}
          onClick={() => call?.setHand(!mine.handRaised)}
        >
          <Hand aria-hidden="true" />
        </Control>
        <DeviceMenu state={state} />
      </span>
      <Button variant="destructive" aria-label="Leave the huddle" onClick={leave}>
        <PhoneOff aria-hidden="true" /> <span className={cn(compact && 'hidden sm:inline')}>Leave</span>
      </Button>
    </>
  );
}

/** Below the top bar on every page while the reader is in a huddle. */
export function HuddleBar() {
  const { state, setOpen } = useHuddle();
  const chat = useChat();
  const title = useTitle(state?.channelId ?? '');
  if (!state) return null;
  const others = state.members.filter((m) => m.userId !== chat.meId);
  const sharing = others.find((m) => m.sharing);
  const speaking = others.filter((m) => state.speaking.has(m.session)).map((m) => chat.nameOf(m.userId));
  const hand = others.find((m) => m.handRaised);
  const line = !state.joined
    ? 'Allow the microphone when your browser asks…'
    : sharing
      ? `${chat.nameOf(sharing.userId)} is sharing their screen`
      : hand
        ? `${chat.nameOf(hand.userId)} raised a hand`
        : speaking.length > 0
          ? `${speaking.join(', ')} ${speaking.length > 1 ? 'are' : 'is'} talking`
          : others.length === 0
            ? 'Waiting for others to join'
            : `With ${others.map((m) => chat.nameOf(m.userId)).join(', ')}`;
  return (
    <section
      aria-label="Huddle"
      className="flex shrink-0 items-center gap-2 border-b border-border bg-accent/60 px-3 py-1.5 print:hidden lg:px-4"
    >
      <Headphones className="size-4 shrink-0 text-success" aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="flex items-center gap-2 text-sm">
          <Link to={`/chat/${state.channelId}`} className="truncate font-semibold hover:underline">
            {title}
          </Link>
          <span className="shrink-0 text-xs text-muted-foreground">
            {state.startedAt ? <Timer since={state.startedAt} /> : null}
          </span>
        </p>
        <p className="truncate text-xs text-muted-foreground">{line}</p>
      </div>
      <div className="hidden -space-x-1.5 lg:flex" aria-hidden="true">
        {state.members.map((m) => (
          <span
            key={m.session}
            className={cn('rounded-full ring-2', state.speaking.has(m.session) ? 'z-10 ring-success' : 'ring-card')}
          >
            <UserAvatar name={chat.nameOf(m.userId)} src={chat.users.get(m.userId)?.avatarUrl ?? null} size="sm" />
          </span>
        ))}
      </div>
      <Control
        label={sharing ? 'See the shared screen' : 'Open the huddle'}
        on={sharing ? true : undefined}
        onClick={() => setOpen(true)}
      >
        <Maximize2 aria-hidden="true" />
      </Control>
      <Controls state={state} compact />
    </section>
  );
}

function Picture({ stream, mirrored, contain }: { stream: MediaStream; mirrored?: boolean; contain?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.srcObject = stream;
    el.play?.()?.catch(() => undefined);
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  // The sound comes from its own connection, so the picture is always silent.
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={cn('size-full', contain ? 'object-contain' : 'object-cover', mirrored && '-scale-x-100')}
    />
  );
}

function Tile({ member: m, state }: { member: ChatHuddleMember; state: CallState }) {
  const chat = useChat();
  const { reactions } = useHuddle();
  const isMe = m.userId === chat.meId;
  const remote = state.remotes.get(m.session);
  const camera = isMe ? state.camera : m.camera ? remote?.streams.camera : null;
  const reaction = reactions.findLast((r) => r.userId === m.userId);
  const name = chat.nameOf(m.userId);
  return (
    <li
      className={cn(
        'relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-slate-800 ring-2',
        state.speaking.has(m.session) ? 'ring-success' : 'ring-transparent',
      )}
    >
      {camera ? (
        <Picture stream={camera} mirrored={isMe} />
      ) : (
        <UserAvatar name={name} src={chat.users.get(m.userId)?.avatarUrl ?? null} size="lg" />
      )}
      {!isMe && !remote?.connected ? (
        <span className="absolute inset-x-0 top-2 text-center text-xs text-slate-300">Connecting…</span>
      ) : null}
      {reaction ? (
        <span key={reaction.id} className="absolute left-2 top-1 text-3xl motion-safe:animate-bounce">
          {reaction.emoji}
        </span>
      ) : null}
      {m.handRaised ? (
        <span role="img" aria-label="Hand raised" className="absolute right-2 top-1 text-2xl">
          ✋
        </span>
      ) : null}
      <span className="absolute bottom-1.5 left-1.5 flex max-w-[calc(100%-0.75rem)] items-center gap-1 rounded bg-slate-950/70 px-1.5 py-0.5 text-xs text-white">
        {m.muted ? <MicOff className="size-3 shrink-0" aria-label="Muted" /> : null}
        <span className="truncate">
          {name}
          {isMe ? ' (you)' : ''}
        </span>
      </span>
    </li>
  );
}

function Invite({ state }: { state: CallState }) {
  const chat = useChat();
  const detail = useQuery({
    queryKey: ['chat', 'detail', state.channelId],
    queryFn: () => chatService.detail(state.channelId),
  });
  const [rung, setRung] = useState<string[]>([]);
  const inside = new Set(state.members.map((m) => m.userId));
  const absent = chat.colleagues.filter((u) => detail.data?.memberIds.includes(u.id) && !inside.has(u.id));
  if (absent.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <UserPlus aria-hidden="true" /> Invite
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 w-64 overflow-y-auto">
        <DropdownMenuLabel>
          {inside.size >= CHAT_MAX_HUDDLE
            ? `Full: up to ${CHAT_MAX_HUDDLE} people`
            : 'Call someone in this conversation'}
        </DropdownMenuLabel>
        {absent.map((u) => (
          <DropdownMenuItem
            key={u.id}
            disabled={inside.size >= CHAT_MAX_HUDDLE}
            onSelect={(e) => {
              e.preventDefault();
              void attempt(chatService.ringHuddle(state.channelId, [u.id])).then((ok) => {
                if (ok) setRung((r) => [...r, u.id]);
              });
            }}
          >
            <PresenceDot userId={u.id} />
            <span className="flex-1 truncate">{u.fullName}</span>
            <span className="text-xs text-muted-foreground">{rung.includes(u.id) ? 'Called' : 'Call'}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Everybody's picture and the shared screen. Closing it only makes the huddle small again. */
export function HuddleView() {
  const { state, open, setOpen } = useHuddle();
  const chat = useChat();
  const title = useTitle(state?.channelId ?? '');
  const screenBox = useRef<HTMLDivElement>(null);
  if (!state) return null;
  const sharer = state.members.find((m) => m.sharing);
  const screen = sharer
    ? sharer.userId === chat.meId
      ? state.screen
      : state.remotes.get(sharer.session)?.streams.screen
    : null;
  const columns = state.members.length > 4 ? 3 : state.members.length > 1 ? 2 : 1;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="xl" focusWindow className="h-[88vh]">
        <DialogHeader
          title={`Huddle · ${title}`}
          description={`${state.members.length} ${state.members.length === 1 ? 'person' : 'people'}. Close this window to go on working; the huddle stays open.`}
        />
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          {screen && sharer ? (
            <div ref={screenBox} className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-slate-950">
              <Picture stream={screen} contain />
              <span className="absolute bottom-2 left-2 rounded bg-slate-950/70 px-2 py-1 text-xs text-white">
                {sharer.userId === chat.meId ? 'Your screen' : `${chat.nameOf(sharer.userId)}'s screen`}
              </span>
              <Button
                size="sm"
                variant="secondary"
                className="absolute bottom-2 right-2"
                onClick={() => {
                  const full = document.fullscreenElement
                    ? document.exitFullscreen()
                    : screenBox.current?.requestFullscreen?.();
                  full?.catch(() => undefined);
                }}
              >
                <Maximize2 aria-hidden="true" /> Full screen
              </Button>
            </div>
          ) : null}
          <ul
            aria-label="People in the huddle"
            className={cn(
              'grid gap-3 p-0.5',
              screen
                ? 'shrink-0 auto-cols-[10rem] grid-flow-col overflow-x-auto'
                : 'mx-auto min-h-0 w-full flex-1 content-center overflow-y-auto sm:max-w-[--fits] sm:[grid-template-columns:repeat(var(--columns),minmax(0,1fr))]',
            )}
            // As large as possible without having to scroll: the window without its header and buttons, 16:9 pictures.
            style={
              {
                '--columns': columns,
                '--fits': `calc((88vh - 13rem) * 16 / 9 * ${columns} / ${Math.ceil(state.members.length / columns)})`,
              } as CSSProperties
            }
          >
            {state.members.map((m) => (
              <Tile key={m.session} member={m} state={state} />
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-border px-4 py-3">
          <Controls state={state} />
          <Invite state={state} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
