import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { Request } from 'express';
import { CHAT_RECORD_PERMISSIONS, SUPER_ADMIN_ROLE_SLUG, type ChatNotifyLevel } from '@akshar/shared';
import { db } from '../../database/db.js';
import { chatChannels, chatMembers } from '../../database/schema.js';
import { actorHas } from '../../middleware/authorize.js';
import { errors } from '../../utils/errors.js';
import { rowsOf, type Executor } from '../../utils/query.js';
import { chatHub } from './chat.hub.js';

export type Channel = typeof chatChannels.$inferSelect;
export type Membership = typeof chatMembers.$inferSelect;

/** Whether the user `userId` holds the permission `key`. */
const holds = (userId: SQL, key: SQL): SQL => sql`exists (
  select 1 from admin_roles ar join roles r on r.id = ar.role_id
  where ar.admin_id = ${userId} and r.is_active and r.deleted_at is null and (r.slug = ${SUPER_ADMIN_ROLE_SLUG} or exists (
    select 1 from role_permissions rp join permissions p on p.id = rp.permission_id
    where rp.role_id = r.id and p.key = ${key})))`;

const NEEDED = sql.join(
  Object.entries(CHAT_RECORD_PERMISSIONS).map(([type, key]) => sql`when ${type} then ${key}`),
  sql` `,
);
/** The channel of an order is open to whoever may open the order. `c` is the alias of the channel. */
export const mayOpen = (c: SQL, userId: SQL): SQL =>
  sql`(${c}.record_type is null or ${holds(userId, sql`(case ${c}.record_type ${NEEDED} end)`)})`;

/** Conversations a user may read: their own, and every public channel. No role reaches private ones. */
export const readable = (channelId: SQL, userId: string): SQL => sql`exists (
  select 1 from chat_channels ac left join chat_members am on am.channel_id = ac.id and am.admin_id = ${userId}
  where ac.id = ${channelId} and (am.admin_id is not null or (ac.kind = 'channel' and not ac.is_private))
    and ${mayOpen(sql`ac`, sql`${userId}::uuid`)})`;

/** A user who may sign in and holds `chat.view`. `a` is the alias of the admins table. */
export const isChatUser = sql`(a.status = 'active' and a.deleted_at is null and ${holds(sql`a.id`, sql`'chat.view'`)})`;

/** New members start with everything before them read. */
export async function addMembership(
  executor: Executor,
  channelId: string,
  ids: string[],
  notify: ChatNotifyLevel = 'mentions',
): Promise<void> {
  if (ids.length === 0) return;
  const last = sql<number>`(select coalesce(max(seq), 0) from chat_messages where channel_id = ${channelId})`;
  await executor
    .insert(chatMembers)
    .values(ids.map((adminId) => ({ channelId, adminId, notify, lastReadSeq: last as unknown as number })))
    .onConflictDoNothing();
}

/** Puts someone in every order and report channel they may open: new people, and those who got a permission later. */
export async function joinRecordChannels(userId: string): Promise<void> {
  await db.execute(sql`
    insert into chat_members (channel_id, admin_id, notify, last_read_seq)
    select c.id, ${userId}, case c.record_type when 'day_end' then 'all' else 'mentions' end,
      coalesce((select max(n.seq) from chat_messages n where n.channel_id = c.id), 0)
    from chat_channels c
    where c.record_type is not null and ${mayOpen(sql`c`, sql`${userId}::uuid`)}
      and not exists (select 1 from chat_members m where m.channel_id = c.id and m.admin_id = ${userId})
    on conflict do nothing`);
}

/** Those of `ids` who use the chat and may open the channel. Without `ids`: everyone who may. */
export async function whoMayOpen(channelId: string, executor: Executor, ids?: string[]): Promise<string[]> {
  if (ids?.length === 0) return [];
  const rows = await rowsOf<{ id: string }>(
    sql`select a.id from admins a join chat_channels c on c.id = ${channelId}
        where ${isChatUser} and ${mayOpen(sql`c`, sql`a.id`)} and ${ids ? sql`a.id in ${ids}` : sql`true`}`,
    executor,
  );
  return rows.map((r) => r.id);
}

/** Loads a conversation the user may read. A private one they are not in looks like one that does not exist. */
export async function readChannel(
  userId: string,
  channelId: string,
  executor: Executor = db,
): Promise<{ channel: Channel; member: Membership | null }> {
  const [row] = await executor
    .select({ channel: chatChannels, member: chatMembers })
    .from(chatChannels)
    .leftJoin(chatMembers, and(eq(chatMembers.channelId, chatChannels.id), eq(chatMembers.adminId, userId)))
    .where(eq(chatChannels.id, channelId))
    .limit(1);
  if (!row || (!row.member && (row.channel.kind === 'dm' || row.channel.isPrivate))) {
    throw errors.notFound('Conversation');
  }
  if (row.channel.recordType && !(await whoMayOpen(channelId, executor, [userId])).length) {
    throw errors.notFound('Conversation');
  }
  return row;
}

/**
 * For writing: the user must have joined, and the channel must not be archived. Writing in the channel of an
 * order joins it, because whoever works on the order belongs there. `joined` says that this just happened.
 */
export async function joinedChannel(
  userId: string,
  channelId: string,
  executor: Executor = db,
): Promise<{ channel: Channel; joined: boolean }> {
  const { channel, member } = await readChannel(userId, channelId, executor);
  if (!member && !channel.recordType) throw errors.forbidden('Join the channel first');
  if (channel.archivedAt) throw errors.conflict('This channel is archived');
  if (!member) await addMembership(executor, channelId, [userId]);
  return { channel, joined: !member };
}

/** Channels are managed by whoever holds `chat.edit`, and by the person who made them. */
export function assertManages(req: Request, channel: Channel): void {
  if (channel.createdBy !== req.auth!.adminId && !actorHas(req, 'chat.edit')) {
    throw errors.forbidden('Only the person who made this channel, or someone who manages channels, can do this');
  }
}

export async function memberIds(channelId: string, executor: Executor = db): Promise<string[]> {
  const rows = await rowsOf<{ id: string }>(
    sql`select m.admin_id as id from chat_members m join chat_channels c on c.id = m.channel_id
        where m.channel_id = ${channelId} and ${mayOpen(sql`c`, sql`m.admin_id`)} order by m.joined_at, m.admin_id`,
    executor,
  );
  return rows.map((r) => r.id);
}

/** Tells the members that the channel changed. People looking at it reload it, and everyone's list follows. */
export async function announceChannel(channelId: string, also: string[] = []): Promise<void> {
  const ids = [...(await memberIds(channelId)), ...also];
  chatHub.publish(ids, { type: 'channel', channelId });
  chatHub.publish(ids, { type: 'home' });
}

/** Refuses people who cannot open the chat, so that nobody writes to someone who will never read it. */
export async function assertChatUsers(ids: string[], executor: Executor = db): Promise<void> {
  if (ids.length === 0) return;
  const rows = await rowsOf(sql`select a.id from admins a where a.id in ${ids} and ${isChatUser}`, executor);
  if (rows.length !== ids.length) throw errors.validation('Someone in the list cannot use the chat');
}
