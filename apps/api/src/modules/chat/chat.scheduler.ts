import { and, eq, isNull, lte, sql } from 'drizzle-orm';
import { allCompanies } from '../../database/companies.js';
import { db, runInCompany } from '../../database/db.js';
import { chatSaved, chatScheduled } from '../../database/schema.js';
import { AppError } from '../../utils/errors.js';
import { dayEndService } from '../day-end/day-end.service.js';
import { filesService } from './chat.files.js';
import { chatHub } from './chat.hub.js';
import { huddlesService } from './chat.huddles.js';
import { messagesService, selectMessages } from './chat.messages.js';
import { chatService } from './chat.service.js';

const EVERY_MS = 15_000;

/** Sends the messages that are due. One that cannot be sent stays on its author's list with the reason. */
async function sendDue(): Promise<void> {
  const due = await db
    .select()
    .from(chatScheduled)
    .where(and(lte(chatScheduled.sendAt, new Date()), isNull(chatScheduled.error)))
    .orderBy(chatScheduled.sendAt);
  for (const item of due) {
    // Taken off first, so that a failure half-way can never send it twice.
    const taken = await db.delete(chatScheduled).where(eq(chatScheduled.id, item.id)).returning();
    if (taken.length === 0) continue;
    try {
      if (!(await chatService.canChat(item.adminId))) continue;
      await messagesService.post(item.adminId, item.channelId, {
        body: item.body,
        parentId: item.parentId,
        broadcast: false,
        fileIds: [],
        sendAt: null,
      });
    } catch (err) {
      const error = err instanceof AppError ? err.message : 'It could not be sent';
      if (!(err instanceof AppError)) console.error('[chat] scheduled message failed', err);
      await db.insert(chatScheduled).values({ ...item, error });
    }
    chatHub.publish([item.adminId], { type: 'home' });
  }
}

async function remindDue(): Promise<void> {
  const due = await db
    .update(chatSaved)
    .set({ reminded: true })
    .where(and(eq(chatSaved.reminded, false), lte(chatSaved.remindAt, new Date())))
    .returning();
  for (const { adminId, messageId } of due) {
    const [message] = await selectMessages(sql`where m.id = ${messageId}`);
    if (message) chatHub.publish([adminId], { type: 'reminder', message });
    chatHub.publish([adminId], { type: 'home' });
  }
}

export async function runDueChatWork(): Promise<void> {
  for (const company of await allCompanies()) {
    if (company.status !== 'active') continue;
    await runInCompany(company, async () => {
      await sendDue();
      await remindDue();
      await huddlesService.expire();
      await filesService.discardOld();
    }).catch((err: unknown) => console.error(`[chat] due work failed for ${company.name}`, err));
    await runInCompany(company, () => dayEndService.runDue()).catch((err: unknown) =>
      console.error(`[day-end] report failed for ${company.name}`, err),
    );
  }
}

/** Returns a function that stops it. */
export function startChatScheduler(): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    runDueChatWork()
      .catch((err: unknown) => console.error('[chat] due work failed', err))
      .finally(() => {
        running = false;
      });
  }, EVERY_MS);
  return () => clearInterval(timer);
}
