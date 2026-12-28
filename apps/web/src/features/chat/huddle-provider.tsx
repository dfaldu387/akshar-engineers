import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Headphones, PhoneOff } from 'lucide-react';
import { toast } from 'sonner';
import type { ChatHuddle } from '@akshar/shared';
import { UserAvatar } from '../../components/common/user-avatar';
import { Button } from '../../components/ui/button';
import { SIGNING_OUT_EVENT } from '../../lib/api';
import { chatService } from '../../services/chat.service';
import { conversationTitle, useChat } from './chat-context';
import { onHuddleEvent } from './chat-live';
import { chatSettings, playSound, showDesktopNote } from './chat-settings';
import { HuddleCall, huddleObstacle, type CallState } from './huddle-call';
import { HuddleContext, type HuddleContextValue, type HuddleReaction } from './huddle-context';
import { HuddleView } from './huddle-view';

const RING_MS = 30_000;
const REACTION_MS = 4000;

interface Ring {
  channelId: string;
  userId: string;
}

/** Keeps a huddle going while its people move around the ERP, and rings when somebody calls. */
export function HuddleProvider({ children }: { children: ReactNode }) {
  const chat = useChat();
  const [huddles, setHuddles] = useState<ReadonlyMap<string, ChatHuddle>>(new Map());
  const [call, setCall] = useState<HuddleCall | null>(null);
  const [state, setState] = useState<CallState | null>(null);
  const [open, setOpen] = useState(false);
  const [ring, setRing] = useState<Ring | null>(null);
  const [reactions, setReactions] = useState<HuddleReaction[]>([]);
  const rev = useRef(0);
  const current = useRef<HuddleCall | null>(null);
  const latest = useRef(chat);
  useEffect(() => {
    latest.current = chat;
  }, [chat]);

  // The overview may be older than an event that came while it was loading.
  useEffect(() => {
    if (!chat.home || chat.home.huddleRev < rev.current) return;
    rev.current = chat.home.huddleRev;
    setHuddles(new Map(chat.home.huddles.map((h) => [h.channelId, h])));
  }, [chat.home]);

  const join = useCallback((channelId: string) => {
    if (current.current?.state.channelId === channelId) return setOpen(true);
    const obstacle = huddleObstacle();
    if (obstacle) return void toast.error(obstacle);
    current.current?.end();
    setRing(null);
    const next: HuddleCall = new HuddleCall(channelId, latest.current.meId, {
      change: () => {
        if (current.current === next) setState(next.state);
      },
      message: (text) => toast.warning(text),
      end: (reason) => {
        if (reason) toast.info(reason);
        if (current.current !== next) return;
        current.current = null;
        setCall(null);
        setState(null);
        setOpen(false);
        setReactions([]);
      },
    });
    current.current = next;
    setCall(next);
    setState(next.state);
    void next.start();
  }, []);
  const leave = useCallback(() => current.current?.end(), []);

  useEffect(() => {
    let reactionId = 0;
    const stop = onHuddleEvent((event, isLeader) => {
      const { meId, users, conversation, nameOf } = latest.current;
      const mine = current.current;
      switch (event.type) {
        case 'huddle': {
          if (mine?.state.channelId === event.channelId) mine.apply(event.huddle, event.rev);
          if (event.rev < rev.current) return;
          rev.current = event.rev;
          setHuddles((all) => {
            const next = new Map(all);
            if (event.huddle) next.set(event.channelId, event.huddle);
            else next.delete(event.channelId);
            return next;
          });
          // Over before it was answered, or answered in another window.
          const over = !event.huddle || event.huddle.members.some((m) => m.userId === meId);
          if (over) setRing((r) => (r?.channelId === event.channelId ? null : r));
          return;
        }
        case 'huddle-signal':
          if (mine?.state.session === event.to) mine.receive(event.from, event.data);
          return;
        case 'huddle-ring': {
          const paused = users.get(meId)?.dndUntil;
          if (paused && new Date(paused) > new Date()) return;
          if (conversation(event.channelId)?.notify === 'none' || mine?.state.channelId === event.channelId) return;
          setRing({ channelId: event.channelId, userId: event.userId });
          if (isLeader && document.visibilityState === 'hidden' && chatSettings.get().desktop) {
            showDesktopNote(`${nameOf(event.userId)} is calling`, 'Click to open the ERP and answer', event.channelId);
          }
          return;
        }
        case 'huddle-declined':
          if (event.userId === meId) setRing((r) => (r?.channelId === event.channelId ? null : r));
          else if (mine?.state.channelId === event.channelId)
            toast.info(`${nameOf(event.userId)} can't join right now`);
          return;
        case 'huddle-reaction': {
          if (mine?.state.channelId !== event.channelId) return;
          const id = ++reactionId;
          setReactions((all) => [...all.slice(-9), { id, userId: event.userId, emoji: event.emoji }]);
          window.setTimeout(() => setReactions((all) => all.filter((r) => r.id !== id)), REACTION_MS);
          return;
        }
        case 'resync':
          return void mine?.push();
      }
    });
    const onLeave = () => current.current?.end();
    window.addEventListener('pagehide', onLeave);
    window.addEventListener(SIGNING_OUT_EVENT, onLeave);
    return () => {
      stop();
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener(SIGNING_OUT_EVENT, onLeave);
      onLeave();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.code !== 'Space' || !current.current) return;
      e.preventDefault();
      void current.current.setMuted(!current.current.state.mine.muted);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const value = useMemo<HuddleContextValue>(
    () => ({ call, state, huddleOf: (id) => huddles.get(id), join, leave, reactions, open, setOpen }),
    [call, state, huddles, join, leave, reactions, open],
  );
  return (
    <HuddleContext.Provider value={value}>
      {children}
      {ring ? <IncomingHuddle key={ring.channelId} ring={ring} onDone={() => setRing(null)} onJoin={join} /> : null}
      {state ? <HuddleView /> : null}
      {[...(state?.remotes ?? [])].map(([session, { streams }]) =>
        streams.audio ? <RemoteSound key={session} stream={streams.audio} speaker={state?.devices.speaker} /> : null,
      )}
    </HuddleContext.Provider>
  );
}

function RemoteSound({ stream, speaker }: { stream: MediaStream; speaker?: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.srcObject = stream;
    // The browser may refuse to play until the page is clicked once; joining was a click.
    el.play?.()?.catch(() => undefined);
    return () => {
      el.srcObject = null;
    };
  }, [stream]);
  useEffect(() => {
    if (speaker) ref.current?.setSinkId?.(speaker).catch(() => undefined);
  }, [speaker]);
  return <audio ref={ref} autoPlay data-huddle-sound="" />;
}

function IncomingHuddle({
  ring,
  onDone,
  onJoin,
}: {
  ring: Ring;
  onDone: () => void;
  onJoin: (channelId: string) => void;
}) {
  const chat = useChat();
  const caller = chat.users.get(ring.userId);
  const name = chat.nameOf(ring.userId);
  const conversation = chat.conversation(ring.channelId);
  const isDirect = conversation?.kind !== 'channel' && (conversation?.others.length ?? 1) === 1;
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    const sound = () => {
      if (chatSettings.get().sound) playSound();
    };
    sound();
    const again = window.setInterval(sound, 2500);
    const stop = window.setTimeout(() => done.current(), RING_MS);
    return () => {
      window.clearInterval(again);
      window.clearTimeout(stop);
    };
  }, []);
  return (
    <div
      role="alertdialog"
      aria-label={`${name} is calling`}
      className="fixed inset-x-4 top-20 z-[60] rounded-xl border border-border bg-card p-4 shadow-overlay sm:left-auto sm:w-80"
    >
      <div className="flex items-center gap-3">
        <UserAvatar name={name} src={caller?.avatarUrl ?? null} size="md" />
        <div className="min-w-0">
          <p className="truncate font-semibold">{name}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Headphones className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isDirect || !conversation
                ? 'invites you to a huddle'
                : `Huddle in ${conversation.name ? '#' : ''}${conversationTitle(chat, conversation)}`}
            </span>
          </p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button className="flex-1" onClick={() => onJoin(ring.channelId)}>
          <Headphones aria-hidden="true" /> Join
        </Button>
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => {
            onDone();
            chatService.declineHuddle(ring.channelId).catch(() => undefined);
          }}
        >
          <PhoneOff aria-hidden="true" /> Decline
        </Button>
      </div>
    </div>
  );
}
