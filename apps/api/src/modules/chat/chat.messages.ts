import type { Request } from 'express';
import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import {
  CHAT_MENTION,
  type ChatActivity,
  type ChatMessage,
  type ChatMessageData,
  type ChatMessagePage,
  type ChatPageQuery,
  type ChatSavedMessage,
  type ChatScheduled,
  type ChatSearchQuery,
  type ChatThread,
  type ChatThreadSummary,
} from '@akshar/shared';
import { db, withTransaction, type Tx } from '../../database/db.js';
import {
  chatChannels,
  chatFiles,
  chatMembers,
  chatMentions,
  chatMessages,
  chatReactions,
  chatSaved,
  chatScheduled,
  chatThreadFollows,
} from '../../database/schema.js';
import { actorHas } from '../../middleware/authorize.js';
import { logActivity } from '../../utils/audit.js';
import { errors } from '../../utils/errors.js';
import { matches, rowsOf, type Executor } from '../../utils/query.js';
import {
  addMembership,
  announceChannel,
  joinedChannel,
  memberIds,
  readChannel,
  readable,
  whoMayOpen,
} from './chat.access.js';
import { eraseFiles } from './chat.files.js';
import { chatHub } from './chat.hub.js';

const PAGE = 50;
const LIST = 50;

const iso = (column: SQL) => sql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Reads messages with everything shown on them. The result does not depend on who asks. `m` is the message. */
export function selectMessages(rest: SQL, executor: Executor = db): Promise<ChatMessage[]> {
  return rowsOf<ChatMessage>(
    sql`select m.id, m.seq::float8 as seq, m.channel_id as "channelId", m.author_id as "authorId",
      m.parent_id as "parentId", m.broadcast, m.kind, m.body, ${iso(sql`m.created_at`)} as "createdAt",
      ${iso(sql`m.edited_at`)} as "editedAt", ${iso(sql`m.deleted_at`)} as "deletedAt",
      case when m.pinned_at is not null then coalesce(m.pinned_by::text, '') end as "pinnedBy",
      coalesce((select json_agg(x.admin_id) from chat_mentions x where x.message_id = m.id), '[]') as mentions,
      coalesce((select json_agg(json_build_object('id', f.id, 'name', f.name, 'size', f.size,
        'isImage', f.image_type is not null) order by f.created_at, f.id)
        from chat_files f where f.message_id = m.id), '[]') as files,
      coalesce((select json_agg(json_build_object('emoji', g.emoji, 'userIds', g.ids) order by g.first)
        from (select emoji, json_agg(admin_id order by created_at) as ids, min(created_at) as first
              from chat_reactions where message_id = m.id group by emoji) g), '[]') as reactions,
      r.n as "replyCount", ${iso(sql`r.last`)} as "lastReplyAt",
      coalesce((select json_agg(p.author_id) from (select author_id from chat_messages
        where parent_id = m.id and deleted_at is null and author_id is not null
        group by author_id order by max(seq) desc limit 4) p), '[]') as "replyUserIds"
    from chat_messages m
    cross join lateral (select count(*)::int as n, max(created_at) as last
      from chat_messages where parent_id = m.id and deleted_at is null) r
    ${rest}`,
    executor,
  );
}

/** A deleted message only stays visible while there are replies under it. */
const SHOWN = sql`(m.deleted_at is null or exists (
  select 1 from chat_messages s where s.parent_id = m.id and s.deleted_at is null))`;

async function oneMessage(id: string, executor: Executor = db): Promise<ChatMessage> {
  const [message] = await selectMessages(sql`where m.id = ${id}`, executor);
  if (!message) throw errors.notFound('Message');
  return message;
}

type Row = typeof chatMessages.$inferSelect;

async function findRow(id: string, executor: Executor = db): Promise<Row> {
  const [row] = await executor
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.id, id), isNull(chatMessages.deletedAt)))
    .limit(1);
  if (!row) throw errors.notFound('Message');
  return row;
}

/** A message in a conversation the user has joined and may write in. */
async function writableRow(userId: string, id: string, executor: Executor = db) {
  const row = await findRow(id, executor);
  await readChannel(userId, row.channelId, executor);
  return { row, ...(await joinedChannel(userId, row.channelId, executor)) };
}

async function readableRow(userId: string, id: string, executor: Executor = db) {
  const row = await findRow(id, executor);
  await readChannel(userId, row.channelId, executor);
  return row;
}

/** The people a text mentions, limited to those in the conversation. */
function mentionedIn(body: string, members: string[]): string[] {
  const found = new Set<string>();
  for (const [, id, group] of body.matchAll(CHAT_MENTION)) {
    if (id && members.includes(id)) found.add(id);
    for (const member of group ? members : []) {
      if (group === 'channel' || chatHub.presence(member) === 'active') found.add(member);
    }
  }
  return [...found];
}

async function follow(tx: Tx, rootId: string, adminId: string, lastReadSeq: number): Promise<void> {
  await tx
    .insert(chatThreadFollows)
    .values({ rootId, adminId, lastReadSeq })
    .onConflictDoUpdate({
      target: [chatThreadFollows.rootId, chatThreadFollows.adminId],
      set: { following: true, lastReadSeq: sql`greatest(${chatThreadFollows.lastReadSeq}, ${lastReadSeq})` },
    });
}

/** Shows a changed message to everyone in its conversation. */
export async function announceChange(channelId: string, ids: string[]): Promise<void> {
  const members = await memberIds(channelId);
  for (const message of await selectMessages(sql`where m.id in ${ids}`)) {
    chatHub.publish(members, { type: 'message', isNew: false, message, followers: [] });
  }
}

/** Adds a note such as "joined the channel" inside a transaction. Pass the id to `announceNew` once it is saved. */
export async function addNote(
  tx: Tx,
  channelId: string,
  authorId: string | null,
  body: string,
  kind: 'system' | 'report' = 'system',
): Promise<string> {
  const [row] = await tx
    .insert(chatMessages)
    .values({ channelId, authorId, kind, body })
    .returning({ id: chatMessages.id });
  return row!.id;
}

export async function announceNew(channelId: string, id: string): Promise<ChatMessage> {
  const message = await oneMessage(id);
  const followers = message.parentId
    ? await db
        .select({ id: chatThreadFollows.adminId })
        .from(chatThreadFollows)
        .where(and(eq(chatThreadFollows.rootId, message.parentId), eq(chatThreadFollows.following, true)))
    : [];
  chatHub.publish(await memberIds(channelId), {
    type: 'message',
    isNew: true,
    message,
    followers: followers.map((f) => f.id),
  });
  return message;
}

export const messagesService = {
  async post(userId: string, channelId: string, input: ChatMessageData): Promise<ChatMessage> {
    let newMembers = false;
    const id = await withTransaction(async (tx) => {
      const { channel, joined } = await joinedChannel(userId, channelId, tx);
      newMembers = joined;
      let members = await memberIds(channelId, tx);
      if (channel.recordType) {
        // Mentioning a colleague in the chat of an order brings them in, if they may see the order.
        const named = [...input.body.matchAll(CHAT_MENTION)].flatMap(([, who]) => (who ? [who] : []));
        const invited = await whoMayOpen(
          channelId,
          tx,
          named.filter((who) => !members.includes(who)),
        );
        if (invited.length > 0) {
          await addMembership(tx, channelId, invited);
          members = [...members, ...invited];
          newMembers = true;
        }
      }
      const parentId = input.parentId;
      let rootAuthor: string | null = null;
      if (parentId) {
        const [root] = await tx.select().from(chatMessages).where(eq(chatMessages.id, parentId)).limit(1);
        if (!root || root.channelId !== channelId || root.parentId || !['user', 'report'].includes(root.kind)) {
          throw errors.notFound('Message');
        }
        rootAuthor = root.authorId;
      }
      const inChannel = !parentId || input.broadcast;
      const [row] = await tx
        .insert(chatMessages)
        .values({
          channelId,
          authorId: userId,
          parentId,
          broadcast: Boolean(parentId) && inChannel,
          body: input.body.trim(),
        })
        .returning();
      const { id, seq } = row!;

      if (input.fileIds.length > 0) {
        const attached = await tx
          .update(chatFiles)
          .set({ messageId: id })
          .where(
            and(
              inArray(chatFiles.id, input.fileIds),
              eq(chatFiles.uploadedBy, userId),
              eq(chatFiles.channelId, channelId),
              isNull(chatFiles.messageId),
            ),
          )
          .returning({ id: chatFiles.id });
        if (attached.length !== input.fileIds.length) throw errors.validation('Attach the files again');
      }

      const mentioned = mentionedIn(input.body, members);
      if (mentioned.length > 0) {
        await tx.insert(chatMentions).values(mentioned.map((adminId) => ({ messageId: id, adminId })));
      }
      if (parentId) {
        // The author of the first message follows the thread unless they chose to stop.
        if (rootAuthor && members.includes(rootAuthor)) {
          await tx.insert(chatThreadFollows).values({ rootId: parentId, adminId: rootAuthor }).onConflictDoNothing();
        }
        for (const adminId of mentioned) if (adminId !== userId) await follow(tx, parentId, adminId, seq - 1);
        await follow(tx, parentId, userId, seq);
      }
      if (inChannel) {
        await tx.update(chatChannels).set({ lastMessageAt: row!.createdAt }).where(eq(chatChannels.id, channelId));
        await tx
          .update(chatMembers)
          .set({ lastReadSeq: sql`greatest(${chatMembers.lastReadSeq}, ${seq})` })
          .where(and(eq(chatMembers.channelId, channelId), eq(chatMembers.adminId, userId)));
        if (channel.kind === 'dm' || channel.recordId) {
          await tx.update(chatMembers).set({ hidden: false }).where(eq(chatMembers.channelId, channelId));
        }
      }
      return id;
    });
    const message = await announceNew(channelId, id);
    if (newMembers) await announceChannel(channelId);
    if (message.parentId) await announceChange(channelId, [message.parentId]);
    return message;
  },

  async edit(userId: string, id: string, body: string): Promise<ChatMessage> {
    const { row } = await writableRow(userId, id);
    if (row.authorId !== userId || row.kind !== 'user') throw errors.forbidden('You can only edit your own messages');
    await withTransaction(async (tx) => {
      const text = body.trim();
      if (!text) {
        const [file] = await tx
          .select({ id: chatFiles.id })
          .from(chatFiles)
          .where(eq(chatFiles.messageId, id))
          .limit(1);
        if (!file) throw errors.validation('Write a message', [{ path: 'body', message: 'Write a message' }]);
      }
      await tx.update(chatMessages).set({ body: text, editedAt: new Date() }).where(eq(chatMessages.id, id));
      const mentioned = mentionedIn(text, await memberIds(row.channelId, tx));
      await tx.delete(chatMentions).where(eq(chatMentions.messageId, id));
      if (mentioned.length > 0) {
        await tx.insert(chatMentions).values(mentioned.map((adminId) => ({ messageId: id, adminId })));
      }
    });
    await announceChange(row.channelId, [id]);
    return oneMessage(id);
  },

  /** Erases the text and the files for good. */
  async remove(req: Request, id: string): Promise<void> {
    const userId = req.auth!.adminId;
    const row = await findRow(id);
    const { channel, member } = await readChannel(userId, row.channelId);
    const own = row.authorId === userId && Boolean(member);
    if (row.kind !== 'user' || (!own && !actorHas(req, 'chat.delete'))) {
      throw errors.forbidden('You can only delete your own messages');
    }
    const keys = await withTransaction(async (tx) => {
      await tx
        .update(chatMessages)
        .set({ body: '', deletedAt: new Date(), pinnedAt: null, pinnedBy: null })
        .where(eq(chatMessages.id, id));
      const files = await tx.delete(chatFiles).where(eq(chatFiles.messageId, id)).returning();
      for (const table of [chatMentions, chatReactions, chatSaved]) {
        await tx.delete(table).where(eq(table.messageId, id));
      }
      if (!own) {
        await logActivity(
          tx,
          {
            actorId: userId,
            action: 'chat.message_removed',
            entityType: 'chat_message',
            entityId: id,
            // The log is open to people who are not in the channel, so a private one is not named.
            metadata: channel.isPrivate || !channel.name ? {} : { ref: `#${channel.name}` },
          },
          req,
        );
      }
      return files.map((f) => f.storageKey);
    });
    await eraseFiles(keys);
    await announceChange(row.channelId, row.parentId ? [id, row.parentId] : [id]);
    // Badges may have counted it.
    chatHub.publish(await memberIds(row.channelId), { type: 'home' });
  },

  async react(userId: string, id: string, emoji: string, on: boolean): Promise<ChatMessage> {
    const { row } = await writableRow(userId, id);
    if (on) {
      const kinds = await db
        .selectDistinct({ emoji: chatReactions.emoji })
        .from(chatReactions)
        .where(eq(chatReactions.messageId, id));
      if (kinds.length >= 30 && !kinds.some((k) => k.emoji === emoji)) {
        throw errors.conflict('This message has too many different reactions');
      }
      await db.insert(chatReactions).values({ messageId: id, adminId: userId, emoji }).onConflictDoNothing();
    } else {
      await db
        .delete(chatReactions)
        .where(and(eq(chatReactions.messageId, id), eq(chatReactions.adminId, userId), eq(chatReactions.emoji, emoji)));
    }
    await announceChange(row.channelId, [id]);
    return oneMessage(id);
  },

  async pin(userId: string, id: string, on: boolean): Promise<ChatMessage> {
    const { row } = await writableRow(userId, id);
    if (row.kind !== 'user') throw errors.validation('This cannot be pinned');
    await db
      .update(chatMessages)
      .set({ pinnedAt: on ? new Date() : null, pinnedBy: on ? userId : null })
      .where(eq(chatMessages.id, id));
    await announceChange(row.channelId, [id]);
    return oneMessage(id);
  },

  async save(userId: string, id: string, on: boolean, remindAt: string | null): Promise<void> {
    await readableRow(userId, id);
    if (on) {
      const values = { remindAt: remindAt ? new Date(remindAt) : null, reminded: false };
      await db
        .insert(chatSaved)
        .values({ messageId: id, adminId: userId, ...values })
        .onConflictDoUpdate({ target: [chatSaved.messageId, chatSaved.adminId], set: values });
    } else {
      await db.delete(chatSaved).where(and(eq(chatSaved.messageId, id), eq(chatSaved.adminId, userId)));
    }
    chatHub.publish([userId], { type: 'home' });
  },

  async page(userId: string, channelId: string, q: ChatPageQuery): Promise<ChatMessagePage> {
    await readChannel(userId, channelId);
    const base = sql`where m.channel_id = ${channelId} and (m.parent_id is null or m.broadcast) and ${SHOWN}`;
    // One more than a page tells whether there is anything beyond it.
    const older = async (before: number | null, inclusive = false) => {
      const limit = before === null ? sql`` : inclusive ? sql`and m.seq <= ${before}` : sql`and m.seq < ${before}`;
      const rows = await selectMessages(sql`${base} ${limit} order by m.seq desc limit ${PAGE + 1}`);
      return { rows: rows.slice(0, PAGE).reverse(), more: rows.length > PAGE };
    };
    const newer = async (after: number) => {
      const rows = await selectMessages(sql`${base} and m.seq > ${after} order by m.seq limit ${PAGE + 1}`);
      return { rows: rows.slice(0, PAGE), more: rows.length > PAGE };
    };
    if (q.around) {
      const target = await readableRow(userId, q.around);
      if (target.channelId !== channelId) throw errors.notFound('Message');
      const [a, b] = await Promise.all([older(target.seq, true), newer(target.seq)]);
      return { messages: [...a.rows, ...b.rows], hasOlder: a.more, hasNewer: b.more };
    }
    if (q.after !== undefined) {
      const { rows, more } = await newer(q.after);
      return { messages: rows, hasOlder: true, hasNewer: more };
    }
    const { rows, more } = await older(q.before ?? null);
    return { messages: rows, hasOlder: more, hasNewer: q.before !== undefined };
  },

  async one(userId: string, id: string): Promise<ChatMessage> {
    await readableRow(userId, id);
    return oneMessage(id);
  },

  async thread(userId: string, rootId: string): Promise<ChatThread> {
    const root = await oneMessage(rootId);
    await readChannel(userId, root.channelId);
    if (root.parentId) throw errors.notFound('Thread');
    const [replies, [state]] = await Promise.all([
      selectMessages(sql`where m.parent_id = ${rootId} and m.deleted_at is null order by m.seq`),
      db
        .select()
        .from(chatThreadFollows)
        .where(and(eq(chatThreadFollows.rootId, rootId), eq(chatThreadFollows.adminId, userId))),
    ]);
    return { root, replies, following: state?.following ?? false, lastReadSeq: state?.lastReadSeq ?? 0 };
  },

  async readThread(userId: string, rootId: string, seq: number): Promise<void> {
    await db
      .update(chatThreadFollows)
      .set({ lastReadSeq: sql`greatest(${chatThreadFollows.lastReadSeq}, ${seq})` })
      .where(and(eq(chatThreadFollows.rootId, rootId), eq(chatThreadFollows.adminId, userId)));
    chatHub.publish([userId], { type: 'home' });
  },

  async followThread(userId: string, rootId: string, on: boolean): Promise<void> {
    const { row } = await writableRow(userId, rootId);
    if (row.parentId) throw errors.notFound('Thread');
    if (on) {
      const [last] = await rowsOf<{ seq: number }>(
        sql`select coalesce(max(seq), 0)::float8 as seq from chat_messages where parent_id = ${rootId}`,
      );
      await withTransaction((tx) => follow(tx, rootId, userId, last!.seq));
    } else {
      // Kept as a row, so that a later reply does not make its author follow again.
      await db
        .insert(chatThreadFollows)
        .values({ rootId, adminId: userId, following: false })
        .onConflictDoUpdate({
          target: [chatThreadFollows.rootId, chatThreadFollows.adminId],
          set: { following: false },
        });
    }
    chatHub.publish([userId], { type: 'home' });
  },

  /** The threads a user follows, latest reply first. */
  async threads(userId: string): Promise<ChatThreadSummary[]> {
    const rows = await rowsOf<{ rootId: string; lastId: string; unread: number }>(
      sql`select f.root_id as "rootId", (array_agg(r.id order by r.seq desc))[1] as "lastId",
            count(*) filter (where r.seq > f.last_read_seq and r.author_id is distinct from ${userId})::int as unread
          from chat_thread_follows f
          join chat_messages r on r.parent_id = f.root_id and r.deleted_at is null
          join chat_members cm on cm.channel_id = r.channel_id and cm.admin_id = f.admin_id
          where f.admin_id = ${userId} and f.following and ${readable(sql`r.channel_id`, userId)}
          group by f.root_id, f.last_read_seq order by max(r.seq) desc limit ${LIST}`,
    );
    const byId = await messagesById(rows.flatMap((r) => [r.rootId, r.lastId]));
    return rows.flatMap((r) => {
      const root = byId.get(r.rootId);
      return root ? [{ root, lastReply: byId.get(r.lastId) ?? null, unread: r.unread }] : [];
    });
  },

  /** Where the user was mentioned, and who reacted to their messages. */
  async activity(userId: string): Promise<ChatActivity[]> {
    const rows = await rowsOf<Omit<ChatActivity, 'message'> & { messageId: string }>(
      sql`select type, message_id as "messageId", ${iso(sql`at`)} as at, user_id as "userId", emoji from (
            select 'mention' as type, m.id as message_id, m.created_at as at, m.author_id as user_id, null as emoji
            from chat_mentions x join chat_messages m on m.id = x.message_id
            where x.admin_id = ${userId} and m.author_id is distinct from ${userId}
              and m.deleted_at is null and ${readable(sql`m.channel_id`, userId)}
            union all
            select 'reaction', m.id, r.created_at, r.admin_id, r.emoji
            from chat_reactions r join chat_messages m on m.id = r.message_id
            where m.author_id = ${userId} and r.admin_id <> ${userId}
              and m.deleted_at is null and ${readable(sql`m.channel_id`, userId)}
          ) t order by t.at desc limit ${LIST}`,
    );
    const byId = await messagesById(rows.map((r) => r.messageId));
    return rows.flatMap(({ messageId, ...rest }) => {
      const message = byId.get(messageId);
      return message ? [{ ...rest, message }] : [];
    });
  },

  async saved(userId: string): Promise<ChatSavedMessage[]> {
    const rows = await db
      .select()
      .from(chatSaved)
      .where(
        and(
          eq(chatSaved.adminId, userId),
          readable(sql`(select channel_id from chat_messages where id = ${chatSaved.messageId})`, userId),
        ),
      )
      .orderBy(desc(chatSaved.savedAt))
      .limit(200);
    const byId = await messagesById(rows.map((r) => r.messageId));
    return rows.flatMap((r) => {
      const message = byId.get(r.messageId);
      return message
        ? [{ message, savedAt: r.savedAt.toISOString(), remindAt: r.remindAt?.toISOString() ?? null }]
        : [];
    });
  },

  async pins(userId: string, channelId: string): Promise<ChatMessage[]> {
    await readChannel(userId, channelId);
    return selectMessages(
      sql`where m.channel_id = ${channelId} and m.pinned_at is not null and m.deleted_at is null
          order by m.pinned_at desc limit 200`,
    );
  },

  /** Messages of a conversation that carry files. */
  async withFiles(userId: string, channelId: string): Promise<ChatMessage[]> {
    await readChannel(userId, channelId);
    return selectMessages(
      sql`where m.channel_id = ${channelId} and m.deleted_at is null
            and exists (select 1 from chat_files f where f.message_id = m.id)
          order by m.seq desc limit 100`,
    );
  },

  async search(userId: string, q: ChatSearchQuery): Promise<ChatMessage[]> {
    const day = sql`(m.created_at at time zone 'Asia/Kolkata')::date`;
    const conditions = [
      sql`m.kind in ('user', 'report') and m.deleted_at is null`,
      readable(sql`m.channel_id`, userId),
      sql`(${matches(q.q, sql`m.body`)} or exists (
        select 1 from chat_files f where f.message_id = m.id and ${matches(q.q, sql`f.name`)}))`,
      q.from ? sql`m.author_id = ${q.from}` : undefined,
      q.channelId ? sql`m.channel_id = ${q.channelId}` : undefined,
      q.hasFile ? sql`exists (select 1 from chat_files f where f.message_id = m.id)` : undefined,
      q.since ? sql`${day} >= ${q.since}` : undefined,
      q.until ? sql`${day} <= ${q.until}` : undefined,
    ].filter((c): c is SQL => c !== undefined);
    return selectMessages(sql`where ${sql.join(conditions, sql` and `)} order by m.seq desc limit ${LIST}`);
  },

  async schedule(userId: string, channelId: string, input: ChatMessageData): Promise<void> {
    await joinedChannel(userId, channelId);
    const sendAt = new Date(input.sendAt!);
    if (sendAt.getTime() < Date.now()) {
      throw errors.validation('Choose a time in the future', [
        { path: 'sendAt', message: 'Choose a time in the future' },
      ]);
    }
    if (input.parentId) {
      const root = await readableRow(userId, input.parentId);
      if (root.channelId !== channelId || root.parentId) throw errors.notFound('Message');
    }
    await db
      .insert(chatScheduled)
      .values({ channelId, adminId: userId, parentId: input.parentId, body: input.body.trim(), sendAt });
    chatHub.publish([userId], { type: 'home' });
  },

  async scheduled(userId: string): Promise<ChatScheduled[]> {
    const rows = await db
      .select()
      .from(chatScheduled)
      .where(eq(chatScheduled.adminId, userId))
      .orderBy(chatScheduled.sendAt);
    return rows.map(({ id, channelId, parentId, body, sendAt, error }) => ({
      id,
      channelId,
      parentId,
      body,
      sendAt: sendAt.toISOString(),
      error,
    }));
  },

  async cancelScheduled(userId: string, id: string): Promise<void> {
    const removed = await db
      .delete(chatScheduled)
      .where(and(eq(chatScheduled.id, id), eq(chatScheduled.adminId, userId)))
      .returning({ id: chatScheduled.id });
    if (removed.length === 0) throw errors.notFound('Scheduled message');
    chatHub.publish([userId], { type: 'home' });
  },
};

async function messagesById(ids: string[]): Promise<Map<string, ChatMessage>> {
  if (ids.length === 0) return new Map();
  const rows = await selectMessages(sql`where m.id in ${[...new Set(ids)]}`);
  return new Map(rows.map((m) => [m.id, m]));
}
