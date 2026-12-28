import type { Response } from 'express';
import type { ChatEvent, ChatPresence } from '@akshar/shared';
import { currentCompany } from '../../database/db.js';

/**
 * The open live connections, per company and user. They are kept in this process: when the API is ever
 * run as several processes, `publish` has to go through something they share, such as Postgres NOTIFY.
 */
interface Person {
  streams: Set<Response>;
  idle: boolean;
}
const companies = new Map<string, Map<string, Person>>();

const people = () => companies.get(currentCompany().id);

const write = (res: Response, event: ChatEvent) => {
  if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
};

export const chatHub = {
  /** Returns true when this is the user's first connection. */
  add(userId: string, res: Response): boolean {
    const id = currentCompany().id;
    const company = companies.get(id) ?? new Map<string, Person>();
    companies.set(id, company);
    const person = company.get(userId);
    if (person) {
      person.streams.add(res);
      return false;
    }
    company.set(userId, { streams: new Set([res]), idle: false });
    return true;
  },

  /** Returns true when it was the user's last connection. */
  remove(userId: string, res: Response): boolean {
    const person = people()?.get(userId);
    if (!person?.streams.delete(res) || person.streams.size > 0) return false;
    people()!.delete(userId);
    return true;
  },

  /** Returns true when this changed something. */
  setIdle(userId: string, idle: boolean): boolean {
    const person = people()?.get(userId);
    if (!person || person.idle === idle) return false;
    person.idle = idle;
    return true;
  },

  presence(userId: string): ChatPresence {
    const person = people()?.get(userId);
    return person && !person.idle ? 'active' : 'away';
  },

  /** Sends to the given users, or to everyone in the company who is connected. */
  publish(userIds: Iterable<string> | 'everyone', event: ChatEvent): void {
    const company = people();
    if (!company) return;
    for (const userId of userIds === 'everyone' ? [...company.keys()] : new Set(userIds)) {
      for (const res of company.get(userId)?.streams ?? []) write(res, event);
    }
  },

  /** Ends every connection, so that the server can stop. Browsers connect again by themselves. */
  closeAll(): void {
    for (const company of companies.values()) {
      for (const person of company.values()) for (const res of person.streams) res.end();
    }
    companies.clear();
  },
};
