import { z } from 'zod';
import {
  CHAT_MAX_FILES,
  CHAT_MAX_GROUP,
  CHAT_MAX_MESSAGE,
  CHAT_NOTIFY_LEVELS,
  CHAT_ORDER_TYPES,
} from '../constants/chat.js';
import { optionalId, requiredText, text } from './fields.js';

const ids = (max: number) =>
  z
    .array(z.uuid('Invalid id'))
    .max(max)
    .transform((v) => [...new Set(v)]);
const flag = z.enum(['true', 'false']).optional();
const seq = z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const optionalTime = z.iso.datetime({ offset: true, error: 'Enter a valid date and time' }).nullable();
/** Emoji only: no letters, so the field cannot carry text. */
const emoji = z
  .string()
  .max(32)
  .regex(/^[^\p{L}\s]+$/u)
  .regex(/\p{Extended_Pictographic}|\p{Regional_Indicator}/u, 'Choose an emoji');

export const chatChannelNameField = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^#/, '').replace(/\s+/g, '-'))
  .pipe(
    z
      .string()
      .min(1, 'Name is required')
      .max(60, 'Use 60 characters or fewer')
      .regex(/^[\p{L}\p{M}\p{N}_-]+$/u, 'Use letters, numbers, hyphens and underscores'),
  );

export const chatChannelSchema = z.object({
  name: chatChannelNameField,
  description: text(500),
  isPrivate: z.boolean().default(false),
  memberIds: ids(500).default([]),
});
export type ChatChannelInput = z.infer<typeof chatChannelSchema>;

export const chatChannelUpdateSchema = z
  .object({ name: chatChannelNameField, topic: text(250), description: text(500), isArchived: z.boolean() })
  .partial();
export type ChatChannelUpdate = z.infer<typeof chatChannelUpdateSchema>;

export const chatMembersSchema = z.object({ memberIds: ids(500).refine((v) => v.length > 0, 'Choose someone') });
export const chatDirectSchema = z.object({ memberIds: ids(CHAT_MAX_GROUP) });

export const chatPrefsSchema = z
  .object({ starred: z.boolean(), hidden: z.boolean(), notify: z.enum(CHAT_NOTIFY_LEVELS) })
  .partial();
export type ChatPrefs = z.infer<typeof chatPrefsSchema>;

/** `unread` moves the marker back as well, for "mark as unread". Without it the marker only moves forward. */
export const chatReadSchema = z.object({ seq, unread: z.boolean().default(false) });

export const chatMessageSchema = z
  .object({
    body: z.string().max(CHAT_MAX_MESSAGE, `Use ${CHAT_MAX_MESSAGE} characters or fewer`).default(''),
    parentId: optionalId,
    broadcast: z.boolean().default(false),
    fileIds: ids(CHAT_MAX_FILES).default([]),
    sendAt: optionalTime.default(null),
  })
  .superRefine((v, ctx) => {
    if (!v.body.trim() && v.fileIds.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['body'], message: 'Write a message' });
    }
    if (v.sendAt && v.fileIds.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['sendAt'], message: 'A message with files cannot be scheduled' });
    }
  });
export type ChatMessageData = z.output<typeof chatMessageSchema>;
export type ChatMessageInput = Partial<ChatMessageData>;

export const chatEditSchema = z.object({ body: z.string().max(CHAT_MAX_MESSAGE) });
export const chatReactionSchema = z.object({ emoji, on: z.boolean() });
export const chatToggleSchema = z.object({ on: z.boolean() });
export const chatSaveSchema = z.object({ on: z.boolean(), remindAt: optionalTime.default(null) });
export const chatTypingSchema = z.object({ parentId: optionalId });
export const chatIdleSchema = z.object({ idle: z.boolean() });

export const chatHuddleStateSchema = z.object({
  session: z.uuid(),
  muted: z.boolean(),
  camera: z.boolean(),
  sharing: z.boolean(),
  handRaised: z.boolean(),
});
export type ChatHuddleState = z.infer<typeof chatHuddleStateSchema>;
/** `rejoin`: the window was in the huddle already and lost its place, so nobody has to be told. */
export const chatHuddleJoinSchema = chatHuddleStateSchema.extend({ rejoin: z.boolean().default(false) });
export type ChatHuddleJoin = z.infer<typeof chatHuddleJoinSchema>;
export const chatHuddleLeaveSchema = z.object({ session: z.uuid() });
export const chatHuddleSignalSchema = z.object({
  session: z.uuid(),
  to: z.uuid(),
  data: z.string().min(1).max(60_000),
});
export type ChatHuddleSignal = z.infer<typeof chatHuddleSignalSchema>;
export const chatHuddleReactionSchema = z.object({ emoji });

export const chatPageSchema = z.object({
  before: seq.optional(),
  after: seq.optional(),
  around: z.uuid().optional(),
});
export type ChatPageQuery = z.infer<typeof chatPageSchema>;

export const chatSearchSchema = z.object({
  q: z.string().trim().max(100).default(''),
  from: z.uuid().optional(),
  channelId: z.uuid().optional(),
  hasFile: flag.transform((v) => v === 'true'),
  since: z.iso.date().optional(),
  until: z.iso.date().optional(),
});
export type ChatSearchQuery = z.infer<typeof chatSearchSchema>;

export const chatProfileSchema = z
  .object({
    statusEmoji: emoji.nullable(),
    statusText: text(100),
    statusUntil: optionalTime,
    dndUntil: optionalTime,
    isAway: z.boolean(),
  })
  .partial();
export type ChatProfileInput = z.infer<typeof chatProfileSchema>;

export const chatOrderSchema = z.object({ type: z.enum(CHAT_ORDER_TYPES), id: z.uuid('Invalid id') });

export const dayEndSettingsSchema = z.object({
  isEnabled: z.boolean(),
  sendAt: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time'),
});
export type DayEndSettingsInput = z.infer<typeof dayEndSettingsSchema>;

export const API_TOKEN_DAYS = [30, 90, 365] as const;
export const apiTokenSchema = z.object({
  name: requiredText('Name', 60),
  /** Null for a key that stays valid until it is removed. */
  days: z.preprocess(
    (v) => (v === '' || v === undefined ? null : v),
    z.coerce
      .number()
      .refine((v) => (API_TOKEN_DAYS as readonly number[]).includes(v), 'Choose how long it stays valid')
      .nullable(),
  ),
});
export type ApiTokenInput = z.infer<typeof apiTokenSchema>;
