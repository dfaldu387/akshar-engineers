import type { ChatNotifyLevel, ChatOrderType, ChatRecordType } from '../constants/chat.js';

export type ChatPresence = 'active' | 'away';

export interface ChatRecord {
  type: ChatRecordType;
  /** The order it belongs to. */
  id: string | null;
}

/** The chat of one order, for the button on its page. */
export interface ChatOrderChannel {
  type: ChatOrderType;
  /** Null until somebody opens the chat of an order from before orders had one. */
  channelId: string | null;
  messages: number;
  unread: number;
}

export interface DayEndSettings {
  isEnabled: boolean;
  /** HH:MM on the shop's clock. */
  sendAt: string;
  lastSentOn: string | null;
}

/** A key for AI programs. The key itself is only shown when it is made. */
export interface ApiToken {
  id: string;
  name: string;
  hint: string;
  ownerName: string;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

export interface ChatUser {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  email: string;
  phone: string | null;
  /** Can sign in and use the chat. Others stay listed because old messages carry their name. */
  isActive: boolean;
  statusEmoji: string | null;
  statusText: string | null;
  /** Notifications are paused until then. */
  dndUntil: string | null;
  presence: ChatPresence;
}

/** A channel or direct conversation the reader is in, as shown in the list on the left. */
export interface ChatConversation {
  id: string;
  kind: 'channel' | 'dm';
  /** Null for direct conversations, which go by their members. */
  name: string | null;
  topic: string | null;
  description: string | null;
  isPrivate: boolean;
  isGeneral: boolean;
  /** Kept by the system for an order or the day-end reports. Null for every other conversation. */
  record: ChatRecord | null;
  isArchived: boolean;
  /** Members of a direct conversation, without the reader. Empty for channels and for notes to oneself. */
  others: string[];
  starred: boolean;
  hidden: boolean;
  notify: ChatNotifyLevel;
  lastReadSeq: number;
  unread: number;
  mentions: number;
  lastMessageAt: string | null;
}

export interface ChatConversationDetail {
  id: string;
  kind: 'channel' | 'dm';
  name: string | null;
  topic: string | null;
  description: string | null;
  isPrivate: boolean;
  isGeneral: boolean;
  /** Kept by the system for an order or the day-end reports. Null for every other conversation. */
  record: ChatRecord | null;
  isArchived: boolean;
  isMember: boolean;
  createdBy: string | null;
  createdAt: string;
  memberIds: string[];
}

export interface ChatChannelListItem {
  id: string;
  name: string;
  description: string | null;
  isPrivate: boolean;
  record: ChatRecord | null;
  isArchived: boolean;
  isMember: boolean;
  memberCount: number;
}

export interface ChatFile {
  id: string;
  name: string;
  size: number;
  /** PNG, JPEG, GIF or WebP, recognised by content. Anything else is only offered as a download. */
  isImage: boolean;
}

export interface ChatMessage {
  id: string;
  /** Position in time; also what "read up to here" is counted in. */
  seq: number;
  channelId: string;
  authorId: string | null;
  parentId: string | null;
  /** A thread reply that is also shown in the conversation. */
  broadcast: boolean;
  /** `system` and `huddle` are notes such as "joined the channel" and "started a huddle". `report` is a day-end report. */
  kind: 'user' | 'system' | 'huddle' | 'report';
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  pinnedBy: string | null;
  mentions: string[];
  files: ChatFile[];
  reactions: Array<{ emoji: string; userIds: string[] }>;
  replyCount: number;
  replyUserIds: string[];
  lastReplyAt: string | null;
}

export interface ChatMessagePage {
  /** Oldest first. */
  messages: ChatMessage[];
  hasOlder: boolean;
  hasNewer: boolean;
}

export interface ChatThread {
  root: ChatMessage;
  replies: ChatMessage[];
  following: boolean;
  lastReadSeq: number;
}

export interface ChatThreadSummary {
  root: ChatMessage;
  lastReply: ChatMessage | null;
  unread: number;
}

export interface ChatActivity {
  type: 'mention' | 'reaction';
  at: string;
  userId: string | null;
  emoji: string | null;
  message: ChatMessage;
}

export interface ChatSavedMessage {
  message: ChatMessage;
  savedAt: string;
  remindAt: string | null;
}

export interface ChatScheduled {
  id: string;
  channelId: string;
  parentId: string | null;
  body: string;
  sendAt: string;
  /** Why it could not be sent, if it was tried. */
  error: string | null;
}

export interface ChatHome {
  users: ChatUser[];
  conversations: ChatConversation[];
  isAway: boolean;
  savedIds: string[];
  /** Saved messages whose reminder has come up. */
  dueReminders: number;
  unreadThreads: number;
  scheduled: number;
  maxFileBytes: number;
  /** Open huddles in the reader's conversations, and how recent this list is. */
  huddles: ChatHuddle[];
  huddleRev: number;
}

export interface ChatHuddleMember {
  userId: string;
  /** The browser window this person is in the huddle with. */
  session: string;
  muted: boolean;
  camera: boolean;
  sharing: boolean;
  handRaised: boolean;
}

export interface ChatHuddle {
  channelId: string;
  startedAt: string;
  /** In the order they joined. */
  members: ChatHuddleMember[];
}

export interface ChatIceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface ChatHuddleJoined {
  huddle: ChatHuddle;
  rev: number;
  iceServers: ChatIceServer[];
}

/** Sent live to the browser. `home` and `channel` say that something has to be loaded again. */
export type ChatEvent =
  /** Sent every 10 seconds, so that a browser notices when the connection has died silently. */
  | { type: 'ping' }
  /** `followers` are the people following the thread of a new reply. */
  | { type: 'message'; isNew: boolean; message: ChatMessage; followers: string[] }
  | { type: 'home' }
  | { type: 'channel'; channelId: string }
  | { type: 'typing'; channelId: string; parentId: string | null; userId: string }
  | { type: 'presence'; userId: string; presence: ChatPresence }
  | { type: 'reminder'; message: ChatMessage }
  /** A huddle started, changed or, with `huddle: null`, ended. The higher `rev` is the newer state. */
  | { type: 'huddle'; channelId: string; rev: number; huddle: ChatHuddle | null }
  /** Somebody calls the reader into a huddle. */
  | { type: 'huddle-ring'; channelId: string; userId: string }
  | { type: 'huddle-declined'; channelId: string; userId: string }
  | { type: 'huddle-reaction'; channelId: string; userId: string; emoji: string }
  /** From one browser window to another, to connect them. Only the two windows understand `data`. */
  | { type: 'huddle-signal'; channelId: string; from: string; to: string; data: string };
