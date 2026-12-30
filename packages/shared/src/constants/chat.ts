export const CHAT_MAX_MESSAGE = 8000;
export const CHAT_MAX_FILES = 10;
/** People in a group conversation, including the one who starts it. More than this belongs in a channel. */
export const CHAT_MAX_GROUP = 9;
/**
 * People in one huddle. Every browser sends its sound and picture to every other one, so more would overload
 * an ordinary computer and internet connection.
 */
export const CHAT_MAX_HUDDLE = 8;
/** The channel everyone is in. It cannot be left, archived or made private. */
export const CHAT_GENERAL = 'general';

/** Channels kept by the system. Reading one needs the same permission as the page it belongs to. */
export const CHAT_RECORD_PERMISSIONS = {
  sales_order: 'sales.view',
  work_order: 'planning.view',
  day_end: 'reports.view',
} as const;
export type ChatRecordType = keyof typeof CHAT_RECORD_PERMISSIONS;
export const CHAT_ORDER_TYPES = ['sales_order', 'work_order'] as const;
export type ChatOrderType = (typeof CHAT_ORDER_TYPES)[number];

export const DAY_END_DEFAULT = { isEnabled: true, sendAt: '20:00' };

export const CHAT_NOTIFY_LEVELS = ['all', 'mentions', 'none'] as const;
export type ChatNotifyLevel = (typeof CHAT_NOTIFY_LEVELS)[number];

/**
 * Mentions are stored in the text as `<@user id>`, so they follow a person who is renamed.
 * `<!channel>` is everyone in the conversation and `<!here>` everyone who is online.
 */
export const CHAT_MENTION = /<@([0-9a-f-]{36})>|<!(channel|here)>/g;
