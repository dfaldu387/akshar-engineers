import { and, eq, isNull, sql } from 'drizzle-orm';
import type { ChatOrderChannel, ChatOrderType, ChatRecordType } from '@akshar/shared';
import { db, withTransaction, type Tx } from '../../database/db.js';
import { chatChannels } from '../../database/schema.js';
import { errors } from '../../utils/errors.js';
import { rowsOf, type Executor } from '../../utils/query.js';
import { addMembership, announceChannel, whoMayOpen, type Channel } from './chat.access.js';
import { addNote } from './chat.messages.js';

const ORDERS = {
  sales_order: { prefix: 'so', label: 'Sales order', table: 'sales_orders', number: 'order_no' },
  work_order: { prefix: 'wo', label: 'Work order', table: 'work_orders', number: 'wo_no' },
} as const;

/** "PO/26-27 8" cannot be a channel name; "po-26-27-8" can. */
const channelName = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'channel';

const find = async (tx: Executor, type: ChatRecordType, id: string | null) => {
  const [row] = await tx
    .select()
    .from(chatChannels)
    .where(and(eq(chatChannels.recordType, type), id ? eq(chatChannels.recordId, id) : isNull(chatChannels.recordId)))
    .limit(1);
  return row;
};

/** The first form of a name that no other channel has: "wo-r-2140", then "wo-r-2140-2". */
async function freeName(tx: Tx, name: string): Promise<string> {
  // Two orders made at once must not settle on the same name.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('chat_channel_name'))`);
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? name : `${name}-${n}`;
    const taken = await tx.select().from(chatChannels).where(eq(chatChannels.name, candidate)).limit(1);
    if (taken.length === 0) return candidate;
  }
}

/** The channel the system keeps for something, made the first time it is asked for. */
export async function systemChannel(
  tx: Tx,
  type: ChatRecordType,
  recordId: string | null,
  values: { name: string; description: string; createdBy?: string },
): Promise<{ channel: Channel; isNew: boolean }> {
  const before = await find(tx, type, recordId);
  if (before) return { channel: before, isNew: false };
  const name = await freeName(tx, channelName(values.name));
  // Somebody else may have made it while this one waited.
  const meanwhile = await find(tx, type, recordId);
  if (meanwhile) return { channel: meanwhile, isNew: false };
  const [channel] = await tx
    .insert(chatChannels)
    .values({ ...values, name, recordType: type, recordId, lastMessageAt: new Date() })
    .returning();
  return { channel: channel!, isNew: true };
}

export const orderChannels = {
  /** Runs with the order in one transaction, so no order is left without its channel. Everyone who may see it is in. */
  async create(
    tx: Tx,
    type: ChatOrderType,
    id: string,
    number: string,
    userId: string,
  ): Promise<{ channelId: string; isNew: boolean }> {
    const { prefix, label } = ORDERS[type];
    const { channel, isNew } = await systemChannel(tx, type, id, {
      name: `${prefix}-${number}`,
      description: `${label} ${number}`,
      createdBy: userId,
    });
    if (isNew) {
      await addNote(tx, channel.id, userId, `opened the chat of ${label.toLowerCase()} ${number}`);
      await addMembership(tx, channel.id, await whoMayOpen(channel.id, tx));
    }
    return { channelId: channel.id, isNew };
  },

  /** Call after saving, so that the channel appears in everyone's list. */
  async announce(type: ChatOrderType, id: string): Promise<void> {
    const channel = await find(db, type, id);
    if (channel) await announceChannel(channel.id);
  },

  /** Follows an order whose number was corrected. */
  async rename(tx: Tx, type: ChatOrderType, id: string, number: string): Promise<void> {
    const channel = await find(tx, type, id);
    const { prefix, label } = ORDERS[type];
    if (!channel) return;
    const name = await freeName(tx, channelName(`${prefix}-${number}`));
    await tx
      .update(chatChannels)
      .set({ name, description: `${label} ${number}`, updatedAt: new Date() })
      .where(eq(chatChannels.id, channel.id));
  },

  async status(userId: string, type: ChatOrderType, id: string): Promise<ChatOrderChannel> {
    const [row] = await rowsOf<Omit<ChatOrderChannel, 'type'>>(
      sql`select c.id as "channelId", count(n.id)::int as messages,
            count(n.id) filter (where n.seq > m.last_read_seq and n.author_id is distinct from ${userId})::int as unread
          from chat_channels c
          left join chat_members m on m.channel_id = c.id and m.admin_id = ${userId}
          left join chat_messages n on n.channel_id = c.id and n.kind = 'user' and n.deleted_at is null
          where c.record_type = ${type} and c.record_id = ${id}
          group by c.id`,
    );
    return { type, ...(row ?? { channelId: null, messages: 0, unread: 0 }) };
  },

  /** Orders from before this, and imported ones, get their channel when somebody first opens it. */
  async open(userId: string, type: ChatOrderType, id: string): Promise<{ channelId: string }> {
    const { table, number } = ORDERS[type];
    const [order] = await rowsOf<{ no: string }>(
      sql`select ${sql.identifier(number)} as no from ${sql.identifier(table)} where id = ${id}`,
      db,
    );
    if (!order) throw errors.notFound(ORDERS[type].label);
    const { channelId, isNew } = await withTransaction((tx) => orderChannels.create(tx, type, id, order.no, userId));
    if (isNew) await announceChannel(channelId);
    return { channelId };
  },
};
