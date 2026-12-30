import { createContext, useContext } from 'react';
import type {
  ChatConversation,
  ChatConversationDetail,
  ChatHome,
  ChatMessage,
  ChatPresence,
  ChatRecord,
  ChatUser,
} from '@akshar/shared';

export interface ChatContextValue {
  home: ChatHome | undefined;
  error: Error | null;
  retry: () => void;
  meId: string;
  users: Map<string, ChatUser>;
  /** People who can use the chat, without the reader. */
  colleagues: ChatUser[];
  labels: Map<string, string>;
  nameOf: (id: string | null) => string;
  presenceOf: (id: string) => ChatPresence;
  conversation: (id: string) => ChatConversation | undefined;
  /** Says which conversation is on screen, so that it does not notify. */
  setViewing: (id: string | null) => void;
  /** Shows a message right after sending, without waiting for the live connection. */
  receive: (message: ChatMessage) => void;
}

export const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat(): ChatContextValue {
  const value = useContext(ChatContext);
  if (!value) throw new Error('useChat must be used within a ChatProvider');
  return value;
}

/** Who a message is from. Day-end reports are written by the system itself. */
export const authorOf = (chat: Pick<ChatContextValue, 'nameOf'>, m: Pick<ChatMessage, 'kind' | 'authorId'>): string =>
  m.kind === 'report' ? 'Day-End Report' : chat.nameOf(m.authorId);

/** Whoever may open an order may write in its channel; the first message joins it. */
export const canWriteIn = (c: ChatConversationDetail): boolean => !c.isArchived && (c.isMember || Boolean(c.record));

/** The page of the order a channel belongs to. */
export function recordPath(record: ChatRecord | null): string | null {
  if (!record?.id) return null;
  return record.type === 'sales_order' ? `/sales-orders/${record.id}` : `/work-orders/${record.id}`;
}

/** What a direct conversation or channel is called. */
export function conversationTitle(
  chat: Pick<ChatContextValue, 'nameOf' | 'meId'>,
  c: { name: string | null; others?: string[]; memberIds?: string[] },
): string {
  if (c.name) return c.name;
  const others = c.others ?? (c.memberIds ?? []).filter((id) => id !== chat.meId);
  return others.length > 0 ? others.map(chat.nameOf).join(', ') : `${chat.nameOf(chat.meId)} (you)`;
}

/** Address of a message; a reply opens in its thread. */
export function messagePath(m: Pick<ChatMessage, 'id' | 'channelId' | 'parentId' | 'broadcast'>): string {
  const inThread = m.parentId && !m.broadcast;
  return `/chat/${m.channelId}?m=${inThread ? m.parentId : m.id}${m.parentId ? `&thread=${m.parentId}` : ''}`;
}

/** Messages waiting for the reader: all of them where everything is meant for them, otherwise their mentions. */
export function waitingIn(c: ChatConversation): number {
  if (c.notify === 'none') return 0;
  return c.kind === 'dm' || c.record?.type === 'day_end' ? c.unread : c.mentions;
}

/** Conversations with something waiting: every direct message, mentions in channels, threads and reminders. */
export function waitingCount(home: ChatHome | undefined): number {
  if (!home) return 0;
  return home.conversations.reduce((sum, c) => sum + waitingIn(c), home.unreadThreads + home.dueReminders);
}

/** For the menu, which is also shown to people without the chat. */
export function useChatBadge(): number {
  return waitingCount(useContext(ChatContext)?.home);
}
