import { createContext, useContext } from 'react';
import type { ChatConversation, ChatHome, ChatMessage, ChatPresence, ChatUser } from '@akshar/shared';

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

/** Conversations with something waiting: every direct message, mentions in channels, threads and reminders. */
export function waitingCount(home: ChatHome | undefined): number {
  if (!home) return 0;
  return home.conversations.reduce(
    (sum, c) => sum + (c.notify === 'none' ? 0 : c.kind === 'dm' ? c.unread : c.mentions),
    home.unreadThreads + home.dueReminders,
  );
}

/** For the menu, which is also shown to people without the chat. */
export function useChatBadge(): number {
  return waitingCount(useContext(ChatContext)?.home);
}
