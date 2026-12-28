import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { Request } from 'express';
import { SUPER_ADMIN_ROLE_SLUG } from '@akshar/shared';
import { db } from '../../database/db.js';
import { chatChannels, chatMembers } from '../../database/schema.js';
import { actorHas } from '../../middleware/authorize.js';
import { errors } from '../../utils/errors.js';
import { rowsOf, type Executor } from '../../utils/query.js';

export type Channel = typeof chatChannels.$inferSelect;
export type Membership = typeof chatMembers.$inferSelect;

/** Conversations a user may read: their own, and every public channel. No role reaches private ones. */
export const readable = (channelId: SQL, userId: string): SQL => sql`exists (
  select 1 from chat_channels ac left join chat_members am on am.channel_id = ac.id and am.admin_id = ${userId}
  where ac.id = ${channelId} and (am.admin_id is not null or (ac.kind = 'channel' and not ac.is_private)))`;

/** A user who may sign in and holds `chat.view`. `a` is the alias of the admins table. */
export const isChatUser = sql`(a.status = 'active' and a.deleted_at is null and exists (
  select 1 from admin_roles ar join roles r on r.id = ar.role_id
  where ar.admin_id = a.id and r.is_active and r.deleted_at is null and (r.slug = ${SUPER_ADMIN_ROLE_SLUG} or exists (
    select 1 from role_permissions rp join permissions p on p.id = rp.permission_id
    where rp.role_id = r.id and p.key = 'chat.view'))))`;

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
  return row;
}

/** For writing: the user must have joined, and the channel must not be archived. */
export async function joinedChannel(
  userId: string,
  channelId: string,
  executor: Executor = db,
): Promise<{ channel: Channel; member: Membership }> {
  const { channel, member } = await readChannel(userId, channelId, executor);
  if (!member) throw errors.forbidden('Join the channel first');
  if (channel.archivedAt) throw errors.conflict('This channel is archived');
  return { channel, member };
}

/** Channels are managed by whoever holds `chat.edit`, and by the person who made them. */
export function assertManages(req: Request, channel: Channel): void {
  if (channel.createdBy !== req.auth!.adminId && !actorHas(req, 'chat.edit')) {
    throw errors.forbidden('Only the person who made this channel, or someone who manages channels, can do this');
  }
}

export async function memberIds(channelId: string, executor: Executor = db): Promise<string[]> {
  const rows = await rowsOf<{ id: string }>(
    sql`select admin_id as id from chat_members where channel_id = ${channelId} order by joined_at, admin_id`,
    executor,
  );
  return rows.map((r) => r.id);
}

/** Refuses people who cannot open the chat, so that nobody writes to someone who will never read it. */
export async function assertChatUsers(ids: string[], executor: Executor = db): Promise<void> {
  if (ids.length === 0) return;
  const rows = await rowsOf(sql`select a.id from admins a where a.id in ${ids} and ${isChatUser}`, executor);
  if (rows.length !== ids.length) throw errors.validation('Someone in the list cannot use the chat');
}
