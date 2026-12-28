import { createHmac } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import {
  CHAT_MAX_HUDDLE,
  type ChatHuddle,
  type ChatHuddleJoin,
  type ChatHuddleJoined,
  type ChatHuddleMember,
  type ChatHuddleSignal,
  type ChatHuddleState,
  type ChatIceServer,
} from '@akshar/shared';
import { env } from '../../config/env.js';
import { currentCompany, db, withTransaction } from '../../database/db.js';
import { chatChannels, chatMembers, chatMessages } from '../../database/schema.js';
import { errors } from '../../utils/errors.js';
import { joinedChannel, memberIds, type Channel } from './chat.access.js';
import { chatHub } from './chat.hub.js';
import { announceChange, announceNew } from './chat.messages.js';

/**
 * Who is in which huddle. Sound and pictures go straight from browser to browser; the API only says who is there
 * and passes on the messages with which two browsers find each other. Like the hub, this lives in one process.
 */
interface Huddle {
  channelId: string;
  startedAt: Date;
  members: Map<string, ChatHuddleMember & { seenAt: number }>;
  /** Everybody who was in it at some point, first the one who started it. */
  attended: Set<string>;
  /** The line in the conversation. */
  note: Promise<string | null>;
}
const companies = new Map<string, Map<string, Huddle>>();

/** A browser reports every 15 seconds, but a hidden tab may be slowed down to once a minute. */
const EXPIRE_MS = 100_000;
const TURN_VALID_S = 12 * 3600;

const huddles = (): Map<string, Huddle> => {
  const { id } = currentCompany();
  const list = companies.get(id) ?? new Map<string, Huddle>();
  companies.set(id, list);
  return list;
};

/** Grows with every change, also across restarts, so that a browser can tell which of two states is newer. */
let rev = 0;
const nextRev = () => (rev = Math.max(rev + 1, Date.now()));

const view = (h: Huddle): ChatHuddle => ({
  channelId: h.channelId,
  startedAt: h.startedAt.toISOString(),
  members: [...h.members.values()].map(({ seenAt: _, ...m }) => m),
});

async function announce(channelId: string, also: string[] = []): Promise<void> {
  const huddle = huddles().get(channelId);
  // Taken now: by the time the members are loaded it may have changed again.
  const event = { type: 'huddle' as const, channelId, rev: nextRev(), huddle: huddle ? view(huddle) : null };
  chatHub.publish([...(await memberIds(channelId)), ...also], event);
}

async function writeNote(channel: Channel, userId: string): Promise<string> {
  const id = await withTransaction(async (tx) => {
    const [row] = await tx
      .insert(chatMessages)
      .values({ channelId: channel.id, authorId: userId, kind: 'huddle', body: 'started a huddle' })
      .returning();
    if (channel.kind === 'dm') {
      await tx.update(chatChannels).set({ lastMessageAt: row!.createdAt }).where(eq(chatChannels.id, channel.id));
      await tx.update(chatMembers).set({ hidden: false }).where(eq(chatMembers.channelId, channel.id));
    }
    return row!.id;
  });
  await announceNew(channel.id, id);
  return id;
}

/** In a direct conversation the line counts as unread, as a missed call does. Whoever joins has not missed it. */
async function markSeen(userId: string, huddle: Huddle): Promise<void> {
  const note = await huddle.note;
  if (!note) return;
  await db
    .update(chatMembers)
    .set({
      lastReadSeq: sql`greatest(${chatMembers.lastReadSeq}, (select seq from chat_messages where id = ${note}))`,
    })
    .where(
      and(
        eq(chatMembers.channelId, huddle.channelId),
        eq(chatMembers.adminId, userId),
        // Older unread messages stay unread.
        sql`not exists (select 1 from chat_messages n where n.channel_id = ${huddle.channelId}
          and n.seq > ${chatMembers.lastReadSeq} and n.seq < (select seq from chat_messages where id = ${note})
          and n.kind = 'user' and n.deleted_at is null and n.author_id is distinct from ${userId})`,
      ),
    );
  chatHub.publish([userId], { type: 'home' });
}

async function finishNote(huddle: Huddle): Promise<void> {
  const note = await huddle.note;
  if (!note) return;
  const minutes = Math.round((Date.now() - huddle.startedAt.getTime()) / 60_000);
  const lasted =
    minutes < 1
      ? 'less than a minute'
      : minutes < 60
        ? `${minutes} min`
        : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  const others = [...huddle.attended].slice(1);
  const body =
    others.length > 0
      ? `started a huddle. It lasted ${lasted}, with ${others.map((id) => `<@${id}>`).join(', ')}`
      : 'started a huddle. Nobody else joined';
  await db.update(chatMessages).set({ body }).where(eq(chatMessages.id, note));
  await announceChange(huddle.channelId, [note]);
}

async function remove(huddle: Huddle, userIds: string[]): Promise<void> {
  const gone = userIds.filter((id) => huddle.members.delete(id));
  if (gone.length === 0) return;
  const ended = huddle.members.size === 0;
  if (ended) huddles().delete(huddle.channelId);
  await announce(huddle.channelId, gone);
  if (ended) await finishNote(huddle);
}

/** Only one screen is shown at a time; whoever shares last takes over. */
function takeScreen(huddle: Huddle, userId: string): void {
  for (const m of huddle.members.values()) if (m.userId !== userId) m.sharing = false;
}

/** Addresses that help browsers in different networks reach each other. TURN passwords are made here and expire. */
function iceServers(userId: string): ChatIceServer[] {
  const list = (v: string) =>
    v
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
  const servers: ChatIceServer[] = [];
  const stun = list(env.HUDDLE_STUN_URLS);
  const turn = list(env.HUDDLE_TURN_URLS);
  if (stun.length > 0) servers.push({ urls: stun });
  if (turn.length > 0 && env.HUDDLE_TURN_SECRET) {
    const username = `${Math.floor(Date.now() / 1000) + TURN_VALID_S}:${userId}`;
    const credential = createHmac('sha1', env.HUDDLE_TURN_SECRET).update(username).digest('base64');
    servers.push({ urls: turn, username, credential });
  }
  return servers;
}

function assertInside(userId: string, channelId: string): Huddle {
  const huddle = huddles().get(channelId);
  if (!huddle?.members.has(userId)) throw errors.notFound('Huddle');
  return huddle;
}

export const huddlesService = {
  /** The huddles in these conversations. The number says how recent this is. */
  current(channelIds: string[]): { huddles: ChatHuddle[]; huddleRev: number } {
    const open = huddles();
    return { huddles: channelIds.flatMap((id) => (open.has(id) ? [view(open.get(id)!)] : [])), huddleRev: rev };
  },

  /** Joins the huddle of a conversation, or starts it. A person is in one huddle, in one window, at a time. */
  async join(userId: string, channelId: string, input: ChatHuddleJoin): Promise<ChatHuddleJoined> {
    const { channel } = await joinedChannel(userId, channelId);
    for (const other of [...huddles().values()]) {
      if (other.channelId !== channelId) await remove(other, [userId]);
    }
    const { rejoin, ...state } = input;
    let huddle = huddles().get(channelId);
    const isNew = !huddle;
    if (huddle && !huddle.members.has(userId) && huddle.members.size >= CHAT_MAX_HUDDLE) {
      throw errors.conflict(`This huddle is full. It takes up to ${CHAT_MAX_HUDDLE} people.`);
    }
    if (!huddle) {
      huddle = {
        channelId,
        startedAt: new Date(),
        members: new Map(),
        attended: new Set(),
        // After a restart the browsers come back by themselves; that is not a new huddle to tell people about.
        note: rejoin
          ? Promise.resolve(null)
          : writeNote(channel, userId).catch((err: unknown) => {
              console.error('[chat] huddle note failed', err);
              return null;
            }),
      };
      huddles().set(channelId, huddle);
    }
    if (state.sharing) takeScreen(huddle, userId);
    huddle.members.set(userId, { userId, ...state, seenAt: Date.now() });
    huddle.attended.add(userId);
    const joined = { huddle: view(huddle), rev: nextRev(), iceServers: iceServers(userId) };
    await announce(channelId);
    if (isNew && !rejoin && channel.kind === 'dm') {
      const others = (await memberIds(channelId)).filter((id) => id !== userId);
      chatHub.publish(others, { type: 'huddle-ring', channelId, userId });
    }
    if (!isNew) await markSeen(userId, huddle);
    return joined;
  },

  /** Sent on every change and every 15 seconds, which also shows that the browser is still there. */
  async update(
    userId: string,
    channelId: string,
    input: ChatHuddleState,
  ): Promise<{ huddle: ChatHuddle; rev: number }> {
    const huddle = assertInside(userId, channelId);
    try {
      await joinedChannel(userId, channelId);
    } catch (err) {
      await remove(huddle, [userId]);
      throw err;
    }
    const member = huddle.members.get(userId);
    if (!member) throw errors.notFound('Huddle');
    if (member.session !== input.session) throw errors.conflict('You joined this huddle from another window');
    const before = JSON.stringify(view(huddle));
    // A screen that somebody else took over stays off until this person shares again.
    if (input.sharing && !member.sharing) takeScreen(huddle, userId);
    Object.assign(member, input, { seenAt: Date.now() });
    if (JSON.stringify(view(huddle)) !== before) await announce(channelId);
    return { huddle: view(huddle), rev: nextRev() };
  },

  async leave(userId: string, channelId: string, session: string): Promise<void> {
    const huddle = huddles().get(channelId);
    if (huddle?.members.get(userId)?.session === session) await remove(huddle, [userId]);
  },

  /** Passes a message from one browser to another inside the same huddle. */
  signal(userId: string, channelId: string, input: ChatHuddleSignal): void {
    const huddle = assertInside(userId, channelId);
    if (huddle.members.get(userId)!.session !== input.session) throw errors.conflict('This window left the huddle');
    // The other one may have left a moment ago, which is no error.
    const to = [...huddle.members.values()].find((m) => m.session === input.to);
    if (!to) return;
    chatHub.publish([to.userId], {
      type: 'huddle-signal',
      channelId,
      from: input.session,
      to: input.to,
      data: input.data,
    });
  },

  async ring(userId: string, channelId: string, ids: string[]): Promise<void> {
    const huddle = assertInside(userId, channelId);
    const members = await memberIds(channelId);
    if (ids.some((id) => !members.includes(id)))
      throw errors.validation('Only people in this conversation can be rung');
    chatHub.publish(
      ids.filter((id) => !huddle.members.has(id)),
      { type: 'huddle-ring', channelId, userId },
    );
  },

  async decline(userId: string, channelId: string): Promise<void> {
    await joinedChannel(userId, channelId);
    const inside = [...(huddles().get(channelId)?.members.keys() ?? [])];
    chatHub.publish([...inside, userId], { type: 'huddle-declined', channelId, userId });
  },

  react(userId: string, channelId: string, emoji: string): void {
    const huddle = assertInside(userId, channelId);
    chatHub.publish(huddle.members.keys(), { type: 'huddle-reaction', channelId, userId, emoji });
  },

  /** For people who left the conversation, or everyone when it is archived. */
  async drop(channelId: string, userId?: string): Promise<void> {
    const huddle = huddles().get(channelId);
    if (huddle) await remove(huddle, userId ? [userId] : [...huddle.members.keys()]);
  },

  /** Takes out browsers that were closed or lost their connection without saying so. */
  async expire(now = Date.now()): Promise<void> {
    for (const huddle of [...huddles().values()]) {
      const silent = [...huddle.members.values()].filter((m) => now - m.seenAt > EXPIRE_MS).map((m) => m.userId);
      await remove(huddle, silent);
    }
  },
};
