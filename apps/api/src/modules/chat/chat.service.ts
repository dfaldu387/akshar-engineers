import type { Request, Response } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import {
  CHAT_GENERAL,
  type ChatChannelInput,
  type ChatChannelListItem,
  type ChatChannelUpdate,
  type ChatConversation,
  type ChatConversationDetail,
  type ChatHome,
  type ChatPrefs,
  type ChatProfileInput,
  type ChatUser,
} from '@akshar/shared';
import { env } from '../../config/env.js';
import { db, withTransaction, type Tx } from '../../database/db.js';
import { chatChannels, chatMembers, chatProfiles } from '../../database/schema.js';
import { authenticate } from '../../middleware/authenticate.js';
import { actorHas } from '../../middleware/authorize.js';
import { logActivity } from '../../utils/audit.js';
import { isUniqueViolation } from '../../utils/db-errors.js';
import { errors } from '../../utils/errors.js';
import { fieldError, rowsOf } from '../../utils/query.js';
import {
  addMembership,
  announceChannel,
  assertChatUsers,
  assertManages,
  isChatUser,
  joinedChannel,
  joinRecordChannels,
  mayOpen,
  memberIds,
  readable,
  readChannel,
  whoMayOpen,
  type Channel,
} from './chat.access.js';
import { chatHub } from './chat.hub.js';
import { huddlesService } from './chat.huddles.js';
import { addNote, announceNew } from './chat.messages.js';

const RECHECK_MS = 25_000;
const PING_MS = 10_000;
/** A page reload closes and opens the connection; the person did not go away. */
const LEAVE_DELAY_MS = 10_000;

/** Everyone who uses the chat is in #general. It is made when the first person of a company opens the chat. */
async function joinGeneral(userId: string): Promise<void> {
  await db
    .insert(chatChannels)
    .values({ name: CHAT_GENERAL, isGeneral: true, description: 'News and questions for everyone' })
    .onConflictDoNothing();
  const [general] = await db.select().from(chatChannels).where(eq(chatChannels.isGeneral, true)).limit(1);
  if (general) await addMembership(db, general.id, [userId]);
}

const RECORD = sql`case when c.record_type is not null
  then json_build_object('type', c.record_type, 'id', c.record_id) end as record`;

const conversations = (userId: string) =>
  rowsOf<ChatConversation>(
    sql`select c.id, c.kind, c.name, c.topic, c.description, c.is_private as "isPrivate", c.is_general as "isGeneral", ${RECORD},
          c.archived_at is not null as "isArchived", m.starred, m.hidden, m.notify,
          m.last_read_seq::float8 as "lastReadSeq", c.last_message_at::text as "lastMessageAt",
          case when c.kind = 'dm' then coalesce((select json_agg(o.admin_id order by o.joined_at, o.admin_id)
            from chat_members o where o.channel_id = c.id and o.admin_id <> ${userId}), '[]') else '[]' end as others,
          u.unread, u.mentions
        from chat_members m join chat_channels c on c.id = m.channel_id
        cross join lateral (
          select count(*)::int as unread, count(*) filter (where exists (
            select 1 from chat_mentions x where x.message_id = n.id and x.admin_id = ${userId}))::int as mentions
          from chat_messages n
          where n.channel_id = c.id and n.seq > m.last_read_seq and (n.kind in ('user', 'report') or (n.kind = 'huddle' and c.kind = 'dm')) and n.deleted_at is null
            and (n.parent_id is null or n.broadcast) and n.author_id is distinct from ${userId}) u
        where m.admin_id = ${userId} and c.archived_at is null and ${mayOpen(sql`c`, sql`m.admin_id`)}
        order by c.name, c.last_message_at desc nulls last`,
  );

async function announcePresence(userId: string): Promise<void> {
  const [profile] = await db.select().from(chatProfiles).where(eq(chatProfiles.adminId, userId)).limit(1);
  const presence = profile?.isAway ? 'away' : chatHub.presence(userId);
  chatHub.publish('everyone', { type: 'presence', userId, presence });
}

async function audit(tx: Tx, req: Request, action: string, channel: Channel): Promise<void> {
  // Private channels are left out: the activity log is open to people who are not in them.
  if (channel.isPrivate) return;
  await logActivity(
    tx,
    {
      actorId: req.auth!.adminId,
      action: `chat.${action}`,
      entityType: 'chat_channel',
      entityId: channel.id,
      metadata: { ref: `#${channel.name}` },
    },
    req,
  );
}

const nameTaken = (err: unknown): never => {
  if (isUniqueViolation(err)) throw errors.conflict('A channel with this name already exists');
  throw err;
};

const assertChannel = (channel: Channel) => {
  if (channel.kind !== 'channel') throw errors.validation('This is not a channel');
};

/** Order channels come and go in the list like direct conversations. */
const isOrder = (channel: Channel) => channel.recordId !== null;

export const chatService = {
  async home(userId: string): Promise<ChatHome> {
    await joinRecordChannels(userId);
    const load = () => conversations(userId);
    const saved = sql`from chat_saved s join chat_messages m on m.id = s.message_id
      where s.admin_id = ${userId} and ${readable(sql`m.channel_id`, userId)}`;
    const [first, users, [mine]] = await Promise.all([
      load(),
      rowsOf<Omit<ChatUser, 'presence'> & { isAway: boolean }>(
        sql`select a.id, a.full_name as "fullName", a.avatar_url as "avatarUrl", a.job_title as "jobTitle",
              a.email, a.phone, ${isChatUser} as "isActive", coalesce(p.is_away, false) as "isAway",
              case when p.status_until > now() or p.status_until is null then p.status_emoji end as "statusEmoji",
              case when p.status_until > now() or p.status_until is null then p.status_text end as "statusText",
              case when p.dnd_until > now()
                then to_char(p.dnd_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end as "dndUntil"
            from admins a left join chat_profiles p on p.admin_id = a.id
            order by lower(a.full_name), a.id`,
      ),
      rowsOf<Pick<ChatHome, 'savedIds' | 'dueReminders' | 'unreadThreads' | 'scheduled'>>(
        sql`select
          coalesce((select json_agg(s.message_id) ${saved}), '[]') as "savedIds",
          (select count(*)::int ${saved} and s.remind_at <= now()) as "dueReminders",
          (select count(*)::int from chat_scheduled where admin_id = ${userId}) as scheduled,
          (select count(*)::int from chat_thread_follows f where f.admin_id = ${userId} and f.following and exists (
            select 1 from chat_messages r
            join chat_members cm on cm.channel_id = r.channel_id and cm.admin_id = ${userId}
            where r.parent_id = f.root_id and r.seq > f.last_read_seq and r.deleted_at is null
              and r.author_id is distinct from ${userId})) as "unreadThreads"`,
      ),
    ]);
    let list = first;
    if (!list.some((c) => c.isGeneral)) {
      await joinGeneral(userId);
      list = await load();
    }
    return {
      conversations: list,
      users: users.map(({ isAway, ...u }) => ({ ...u, presence: isAway ? 'away' : chatHub.presence(u.id) })),
      isAway: users.find((u) => u.id === userId)?.isAway ?? false,
      ...mine!,
      maxFileBytes: env.MAX_CHAT_FILE_BYTES,
      ...huddlesService.current(list.map((c) => c.id)),
    };
  },

  /** Every channel the user may see: the public ones and their own. */
  async channels(userId: string): Promise<ChatChannelListItem[]> {
    return rowsOf<ChatChannelListItem>(
      sql`select c.id, c.name, c.description, c.is_private as "isPrivate", ${RECORD}, c.archived_at is not null as "isArchived",
            m.admin_id is not null as "isMember",
            (select count(*)::int from chat_members x where x.channel_id = c.id) as "memberCount"
          from chat_channels c left join chat_members m on m.channel_id = c.id and m.admin_id = ${userId}
          where c.kind = 'channel' and (not c.is_private or m.admin_id is not null)
            and ${mayOpen(sql`c`, sql`${userId}::uuid`)}
          order by c.archived_at is not null, c.record_type is not null, c.name`,
    );
  },

  async detail(userId: string, channelId: string): Promise<ChatConversationDetail> {
    const { channel: c, member } = await readChannel(userId, channelId);
    return {
      id: c.id,
      kind: c.kind as 'channel' | 'dm',
      name: c.name,
      topic: c.topic,
      description: c.description,
      isPrivate: c.isPrivate,
      isGeneral: c.isGeneral,
      record: c.recordType ? { type: c.recordType, id: c.recordId } : null,
      isArchived: c.archivedAt !== null,
      isMember: member !== null,
      createdBy: c.createdBy,
      createdAt: c.createdAt.toISOString(),
      memberIds: await memberIds(channelId),
    };
  },

  async create(req: Request, input: ChatChannelInput): Promise<ChatConversationDetail> {
    const userId = req.auth!.adminId;
    const others = input.memberIds.filter((id) => id !== userId);
    await assertChatUsers(others);
    const channel = await withTransaction(async (tx) => {
      const [row] = await tx
        .insert(chatChannels)
        .values({
          name: input.name,
          description: input.description ?? null,
          isPrivate: input.isPrivate,
          createdBy: userId,
          lastMessageAt: new Date(),
        })
        .returning();
      await addMembership(tx, row!.id, [userId]);
      await addMembership(tx, row!.id, others);
      await addNote(tx, row!.id, userId, 'created this channel');
      await audit(tx, req, 'channel_created', row!);
      return row!;
    }).catch(nameTaken);
    await announceChannel(channel.id);
    return chatService.detail(userId, channel.id);
  },

  async update(req: Request, channelId: string, input: ChatChannelUpdate): Promise<ChatConversationDetail> {
    const userId = req.auth!.adminId;
    const { channel, member } = await readChannel(userId, channelId);
    assertChannel(channel);
    const renamed = input.name !== undefined && input.name !== channel.name;
    const archiving = input.isArchived !== undefined && input.isArchived !== (channel.archivedAt !== null);
    if (renamed || archiving) assertManages(req, channel);
    else if (!member) throw errors.forbidden('Join the channel first');
    if (channel.isGeneral && (renamed || archiving)) {
      throw errors.conflict('#general is for everyone and cannot be renamed or archived');
    }
    if (channel.recordType && (renamed || archiving)) {
      throw errors.conflict('This channel is kept by the system and cannot be renamed or archived');
    }
    if (channel.archivedAt && !(archiving && !input.isArchived)) throw errors.conflict('This channel is archived');

    const notes: string[] = [];
    if (renamed) notes.push(`renamed the channel to #${input.name}`);
    if (input.topic !== undefined && (input.topic ?? null) !== channel.topic) {
      notes.push(input.topic ? `set the topic: ${input.topic}` : 'cleared the topic');
    }
    if (archiving) notes.push(input.isArchived ? 'archived this channel' : 'reopened this channel');

    const noteIds = await withTransaction(async (tx) => {
      const { isArchived, ...fields } = input;
      const [row] = await tx
        .update(chatChannels)
        .set({ ...fields, ...(archiving ? { archivedAt: isArchived ? new Date() : null } : {}), updatedAt: new Date() })
        .where(eq(chatChannels.id, channelId))
        .returning();
      if (renamed) await audit(tx, req, 'channel_renamed', row!);
      if (archiving) await audit(tx, req, isArchived ? 'channel_archived' : 'channel_reopened', row!);
      const ids: string[] = [];
      for (const note of notes) ids.push(await addNote(tx, channelId, userId, note));
      return ids;
    }).catch(nameTaken);
    for (const id of noteIds) await announceNew(channelId, id);
    await announceChannel(channelId);
    if (input.isArchived) await huddlesService.drop(channelId);
    return chatService.detail(userId, channelId);
  },

  async join(userId: string, channelId: string): Promise<void> {
    const { channel, member } = await readChannel(userId, channelId);
    if (member) return;
    if (channel.archivedAt) throw errors.conflict('This channel is archived');
    const note = await withTransaction(async (tx) => {
      await addMembership(tx, channelId, [userId]);
      return addNote(tx, channelId, userId, 'joined the channel');
    });
    await announceNew(channelId, note);
    await announceChannel(channelId);
  },

  async addMembers(userId: string, channelId: string, ids: string[]): Promise<void> {
    const { channel } = await joinedChannel(userId, channelId);
    assertChannel(channel);
    const present = await memberIds(channelId);
    const added = ids.filter((id) => !present.includes(id));
    if (added.length === 0) return;
    await assertChatUsers(added);
    if (channel.recordType && (await whoMayOpen(channelId, db, added)).length < added.length) {
      throw errors.validation('Someone in the list has no permission to see this');
    }
    const note = await withTransaction(async (tx) => {
      await addMembership(tx, channelId, added);
      return addNote(tx, channelId, userId, `added ${added.map((id) => `<@${id}>`).join(', ')}`);
    });
    await announceNew(channelId, note);
    await announceChannel(channelId);
  },

  /** Leaving a channel, or removing someone else from it. */
  async removeMember(req: Request, channelId: string, memberId: string): Promise<void> {
    const userId = req.auth!.adminId;
    const { channel, member } = await readChannel(userId, channelId);
    assertChannel(channel);
    const leaving = memberId === userId;
    if (leaving && !member) return;
    if (!leaving) assertManages(req, channel);
    if (channel.isGeneral) throw errors.conflict('Everyone stays in #general');
    if (channel.recordType) throw errors.conflict('Everyone who may see this stays in the channel');
    const note = await withTransaction(async (tx) => {
      await tx.select().from(chatChannels).where(eq(chatChannels.id, channelId)).for('update');
      if (channel.isPrivate && (await memberIds(channelId, tx)).length === 1) {
        throw errors.conflict('You are the last person here. Archive the channel instead.');
      }
      const gone = await tx
        .delete(chatMembers)
        .where(and(eq(chatMembers.channelId, channelId), eq(chatMembers.adminId, memberId)))
        .returning();
      if (gone.length === 0) throw errors.notFound('Member');
      return addNote(tx, channelId, userId, leaving ? 'left the channel' : `removed <@${memberId}>`);
    });
    await announceNew(channelId, note);
    await announceChannel(channelId, [memberId]);
    await huddlesService.drop(channelId, memberId);
  },

  /** Opens the direct conversation of these people, making it the first time. */
  async openDirect(userId: string, others: string[]): Promise<ChatConversationDetail> {
    const ids = [...new Set([userId, ...others])].sort();
    const dmKey = ids.join(',');
    let [channel] = await db.select().from(chatChannels).where(eq(chatChannels.dmKey, dmKey)).limit(1);
    if (!channel) {
      await assertChatUsers(ids);
      channel = await withTransaction(async (tx) => {
        await tx
          .insert(chatChannels)
          .values({ kind: 'dm', dmKey, isPrivate: true, createdBy: userId })
          .onConflictDoNothing();
        const [row] = await tx.select().from(chatChannels).where(eq(chatChannels.dmKey, dmKey)).limit(1);
        // The others see it once something is written.
        await tx
          .insert(chatMembers)
          .values(ids.map((adminId) => ({ channelId: row!.id, adminId, hidden: adminId !== userId })))
          .onConflictDoNothing();
        return row!;
      });
    }
    await db
      .update(chatMembers)
      .set({ hidden: false })
      .where(and(eq(chatMembers.channelId, channel!.id), eq(chatMembers.adminId, userId)));
    chatHub.publish([userId], { type: 'home' });
    return chatService.detail(userId, channel!.id);
  },

  async setPrefs(userId: string, channelId: string, prefs: ChatPrefs): Promise<void> {
    const { channel, member } = await readChannel(userId, channelId);
    if (!member) throw errors.forbidden('Join the channel first');
    if (prefs.hidden) {
      if (channel.kind !== 'dm' && !isOrder(channel)) throw errors.validation('Leave the channel instead');
    }
    if (Object.keys(prefs).length > 0) {
      await db
        .update(chatMembers)
        .set(prefs)
        .where(and(eq(chatMembers.channelId, channelId), eq(chatMembers.adminId, userId)));
    }
    chatHub.publish([userId], { type: 'home' });
  },

  async markRead(userId: string, channelId: string, seq: number, unread: boolean): Promise<void> {
    await db
      .update(chatMembers)
      .set({ lastReadSeq: unread ? seq : sql`greatest(${chatMembers.lastReadSeq}, ${seq})` })
      .where(and(eq(chatMembers.channelId, channelId), eq(chatMembers.adminId, userId)));
    chatHub.publish([userId], { type: 'home' });
  },

  async typing(userId: string, channelId: string, parentId: string | null): Promise<void> {
    // Not `joinedChannel`: beginning to type must not join the channel of an order.
    const { member } = await readChannel(userId, channelId);
    if (!member) return;
    const others = (await memberIds(channelId)).filter((id) => id !== userId);
    chatHub.publish(others, { type: 'typing', channelId, parentId, userId });
  },

  async setProfile(userId: string, input: ChatProfileInput): Promise<void> {
    const { statusUntil, dndUntil, ...rest } = input;
    const time = (v: string | null) => (v ? new Date(v) : null);
    if (dndUntil && new Date(dndUntil) < new Date()) throw fieldError('dndUntil', 'Choose a time in the future');
    const values = {
      ...rest,
      ...(statusUntil === undefined ? {} : { statusUntil: time(statusUntil) }),
      ...(dndUntil === undefined ? {} : { dndUntil: time(dndUntil) }),
    };
    if (Object.keys(values).length === 0) return;
    await db
      .insert(chatProfiles)
      .values({ adminId: userId, ...values })
      .onConflictDoUpdate({ target: chatProfiles.adminId, set: values });
    chatHub.publish('everyone', { type: 'home' });
  },

  async setIdle(userId: string, idle: boolean): Promise<void> {
    if (chatHub.setIdle(userId, idle)) await announcePresence(userId);
  },

  /** Keeps the connection open and writes events to it as they happen. */
  async stream(req: Request, res: Response): Promise<void> {
    const userId = req.auth!.adminId;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // Tells nginx to pass events on at once.
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    const isFirst = chatHub.add(userId, res);

    // Signing out, losing the permission or the end of the subscription must also end the connection.
    const recheck = setInterval(() => {
      authenticate(req, res, () => undefined)
        .then(() => {
          if (!actorHas(req, 'chat.view')) res.end();
        })
        .catch(() => res.end());
    }, RECHECK_MS);
    const ping = setInterval(() => {
      if (!res.writableEnded) res.write('data: {"type":"ping"}\n\n');
    }, PING_MS);

    await new Promise<void>((resolve) => {
      res.on('close', resolve);
      if (isFirst) announcePresence(userId).catch(() => undefined);
    });
    clearInterval(recheck);
    clearInterval(ping);
    if (chatHub.remove(userId, res)) {
      setTimeout(() => {
        if (chatHub.presence(userId) === 'away') announcePresence(userId).catch(() => undefined);
      }, LEAVE_DELAY_MS).unref();
    }
  },

  /** For the scheduler: whether the author of a scheduled message may still write. */
  async canChat(userId: string): Promise<boolean> {
    return (await rowsOf(sql`select 1 from admins a where a.id = ${userId} and ${isChatUser}`)).length > 0;
  },
};
