import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  CHAT_RECORD_PERMISSIONS,
  chatOrderSchema,
  chatChannelSchema,
  chatChannelUpdateSchema,
  chatDirectSchema,
  chatEditSchema,
  chatHuddleJoinSchema,
  chatHuddleLeaveSchema,
  chatHuddleReactionSchema,
  chatHuddleSignalSchema,
  chatHuddleStateSchema,
  chatIdleSchema,
  chatMembersSchema,
  chatMessageSchema,
  chatPageSchema,
  chatPrefsSchema,
  chatProfileSchema,
  chatReactionSchema,
  chatReadSchema,
  chatSaveSchema,
  chatSearchSchema,
  chatToggleSchema,
  chatTypingSchema,
} from '@akshar/shared';
import { authenticate } from '../../middleware/authenticate.js';
import { actorHas, requirePermission } from '../../middleware/authorize.js';
import { chatRateLimit } from '../../middleware/rate-limit.js';
import { parse } from '../../middleware/validate.js';
import { asyncRoute } from '../../utils/async.js';
import { errors } from '../../utils/errors.js';
import { uuidParam } from '../../utils/query.js';
import { sendOk } from '../../utils/response.js';
import { chatUpload, filesService } from './chat.files.js';
import { huddlesService as huddles } from './chat.huddles.js';
import { messagesService as messages } from './chat.messages.js';
import { orderChannels } from './chat.records.js';
import { chatService as chat } from './chat.service.js';

/**
 * @openapi
 * /chat/home:
 *   get:
 *     tags: [Chat]
 *     summary: Everything around the conversations; people, the reader's conversations with unread counts, saved ids
 *     responses:
 *       200: { description: Chat overview }
 * /chat/stream:
 *   get:
 *     tags: [Chat]
 *     summary: Live events as text/event-stream (new and changed messages, typing, presence)
 *     responses:
 *       200: { description: Open connection }
 * /chat/channels:
 *   get:
 *     tags: [Chat]
 *     summary: Public channels and the reader's private ones
 *     responses:
 *       200: { description: Channels }
 *   post:
 *     tags: [Chat]
 *     summary: Create a channel (PATCH /chat/channels/{id} renames, describes or archives it)
 *     responses:
 *       201: { description: Channel }
 *       409: { $ref: '#/components/responses/Conflict' }
 * /chat/direct:
 *   post:
 *     tags: [Chat]
 *     summary: Open the direct conversation with up to 8 people
 *     responses:
 *       200: { description: Conversation }
 * /chat/channels/{id}/messages:
 *   get:
 *     tags: [Chat]
 *     summary: A page of messages (`before` or `after` a position, or `around` a message)
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Messages, oldest first }
 *   post:
 *     tags: [Chat]
 *     summary: Send a message or thread reply, now or at `sendAt`
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       201: { description: Message }
 *       403: { $ref: '#/components/responses/Forbidden' }
 * /chat/channels/{id}/huddle:
 *   post:
 *     tags: [Chat]
 *     summary: Join or start the huddle (PUT reports the state every 15 seconds, POST .../leave leaves it)
 *     parameters:
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: The huddle and the servers that help browsers connect }
 *       409: { $ref: '#/components/responses/Conflict' }
 * /chat/search:
 *   get:
 *     tags: [Chat]
 *     summary: Search messages and file names in the conversations the reader may see
 *     responses:
 *       200: { description: Messages, newest first }
 * /chat/orders/{type}/{id}:
 *   get:
 *     tags: [Chat]
 *     summary: The channel of a sales order or work order, with how many messages it has
 *     parameters:
 *       - { name: type, in: path, required: true, schema: { type: string, enum: [sales_order, work_order] } }
 *       - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200: { description: Channel }
 *   post:
 *     tags: [Chat]
 *     summary: Opens that channel, making it for an order from before orders had one
 *     responses:
 *       200: { description: Channel id }
 */
export const chatRouter = Router();
chatRouter.use(asyncRoute(authenticate), requirePermission('chat.view'), chatRateLimit);

const me = (req: Request) => req.auth!.adminId;
/** Answers with what `fn` returns, or with `{ ok: true }` when it returns nothing. */
const route = (fn: (req: Request) => Promise<unknown>, status = 200): RequestHandler =>
  asyncRoute(async (req: Request, res: Response) => sendOk(res, (await fn(req)) ?? { ok: true }, status));

chatRouter.get(
  '/home',
  route((req) => chat.home(me(req))),
);
chatRouter.get(
  '/stream',
  asyncRoute((req: Request, res: Response) => chat.stream(req, res)),
);
chatRouter.put(
  '/idle',
  route((req) => chat.setIdle(me(req), parse(chatIdleSchema, req.body).idle)),
);
chatRouter.patch(
  '/me',
  route((req) => chat.setProfile(me(req), parse(chatProfileSchema, req.body))),
);

/** The permission of the order itself is needed too. */
const orderOf = (req: Request) => {
  const order = parse(chatOrderSchema, req.params);
  if (!actorHas(req, CHAT_RECORD_PERMISSIONS[order.type])) throw errors.forbidden();
  return order;
};
chatRouter.get(
  '/orders/:type/:id',
  route((req) => {
    const { type, id } = orderOf(req);
    return orderChannels.status(me(req), type, id);
  }),
);
chatRouter.post(
  '/orders/:type/:id',
  route((req) => {
    const { type, id } = orderOf(req);
    return orderChannels.open(me(req), type, id);
  }),
);

chatRouter.get(
  '/threads',
  route((req) => messages.threads(me(req))),
);
chatRouter.get(
  '/activity',
  route((req) => messages.activity(me(req))),
);
chatRouter.get(
  '/saved',
  route((req) => messages.saved(me(req))),
);
chatRouter.get(
  '/scheduled',
  route((req) => messages.scheduled(me(req))),
);
chatRouter.delete(
  '/scheduled/:id',
  route((req) => messages.cancelScheduled(me(req), uuidParam(req))),
);
chatRouter.get(
  '/search',
  route((req) => messages.search(me(req), parse(chatSearchSchema, req.query))),
);

chatRouter.post(
  '/direct',
  route((req) => chat.openDirect(me(req), parse(chatDirectSchema, req.body).memberIds)),
);
chatRouter.get(
  '/channels',
  route((req) => chat.channels(me(req))),
);
chatRouter.post(
  '/channels',
  requirePermission('chat.create'),
  route((req) => chat.create(req, parse(chatChannelSchema, req.body)), 201),
);
chatRouter.get(
  '/channels/:id',
  route((req) => chat.detail(me(req), uuidParam(req))),
);
chatRouter.patch(
  '/channels/:id',
  route((req) => chat.update(req, uuidParam(req), parse(chatChannelUpdateSchema, req.body))),
);
chatRouter.post(
  '/channels/:id/join',
  route((req) => chat.join(me(req), uuidParam(req))),
);
chatRouter.post(
  '/channels/:id/members',
  route((req) => chat.addMembers(me(req), uuidParam(req), parse(chatMembersSchema, req.body).memberIds)),
);
chatRouter.delete(
  '/channels/:id/members/:memberId',
  route((req) => chat.removeMember(req, uuidParam(req), uuidParam(req, 'memberId'))),
);
chatRouter.patch(
  '/channels/:id/prefs',
  route((req) => chat.setPrefs(me(req), uuidParam(req), parse(chatPrefsSchema, req.body))),
);
chatRouter.post(
  '/channels/:id/read',
  route((req) => {
    const { seq, unread } = parse(chatReadSchema, req.body);
    return chat.markRead(me(req), uuidParam(req), seq, unread);
  }),
);
chatRouter.post(
  '/channels/:id/typing',
  route((req) => chat.typing(me(req), uuidParam(req), parse(chatTypingSchema, req.body).parentId)),
);
chatRouter.get(
  '/channels/:id/pins',
  route((req) => messages.pins(me(req), uuidParam(req))),
);
chatRouter.get(
  '/channels/:id/files',
  route((req) => messages.withFiles(me(req), uuidParam(req))),
);
chatRouter.post(
  '/channels/:id/files',
  chatUpload,
  route((req) => filesService.add(me(req), uuidParam(req), req.file), 201),
);
chatRouter.get(
  '/channels/:id/messages',
  route((req) => messages.page(me(req), uuidParam(req), parse(chatPageSchema, req.query))),
);
chatRouter.post(
  '/channels/:id/messages',
  route(async (req) => {
    const input = parse(chatMessageSchema, req.body);
    return input.sendAt
      ? messages.schedule(me(req), uuidParam(req), input)
      : messages.post(me(req), uuidParam(req), input);
  }, 201),
);

chatRouter.post(
  '/channels/:id/huddle',
  route((req) => huddles.join(me(req), uuidParam(req), parse(chatHuddleJoinSchema, req.body))),
);
chatRouter.put(
  '/channels/:id/huddle',
  route((req) => huddles.update(me(req), uuidParam(req), parse(chatHuddleStateSchema, req.body))),
);
chatRouter.post(
  '/channels/:id/huddle/leave',
  route((req) => huddles.leave(me(req), uuidParam(req), parse(chatHuddleLeaveSchema, req.body).session)),
);
chatRouter.post(
  '/channels/:id/huddle/signal',
  route(async (req) => huddles.signal(me(req), uuidParam(req), parse(chatHuddleSignalSchema, req.body))),
);
chatRouter.post(
  '/channels/:id/huddle/ring',
  route((req) => huddles.ring(me(req), uuidParam(req), parse(chatMembersSchema, req.body).memberIds)),
);
chatRouter.post(
  '/channels/:id/huddle/decline',
  route((req) => huddles.decline(me(req), uuidParam(req))),
);
chatRouter.post(
  '/channels/:id/huddle/reaction',
  route(async (req) => huddles.react(me(req), uuidParam(req), parse(chatHuddleReactionSchema, req.body).emoji)),
);

chatRouter.get(
  '/messages/:id',
  route((req) => messages.one(me(req), uuidParam(req))),
);
chatRouter.patch(
  '/messages/:id',
  route((req) => messages.edit(me(req), uuidParam(req), parse(chatEditSchema, req.body).body)),
);
chatRouter.delete(
  '/messages/:id',
  route((req) => messages.remove(req, uuidParam(req))),
);
chatRouter.put(
  '/messages/:id/reactions',
  route((req) => {
    const { emoji, on } = parse(chatReactionSchema, req.body);
    return messages.react(me(req), uuidParam(req), emoji, on);
  }),
);
chatRouter.put(
  '/messages/:id/pin',
  route((req) => messages.pin(me(req), uuidParam(req), parse(chatToggleSchema, req.body).on)),
);
chatRouter.put(
  '/messages/:id/saved',
  route((req) => {
    const { on, remindAt } = parse(chatSaveSchema, req.body);
    return messages.save(me(req), uuidParam(req), on, remindAt);
  }),
);
chatRouter.get(
  '/messages/:id/thread',
  route((req) => messages.thread(me(req), uuidParam(req))),
);
chatRouter.post(
  '/messages/:id/thread/read',
  route((req) => messages.readThread(me(req), uuidParam(req), parse(chatReadSchema, req.body).seq)),
);
chatRouter.put(
  '/messages/:id/thread/follow',
  route((req) => messages.followThread(me(req), uuidParam(req), parse(chatToggleSchema, req.body).on)),
);

chatRouter.get(
  '/files/:id',
  asyncRoute((req: Request, res: Response) => filesService.send(req, res, uuidParam(req))),
);
chatRouter.delete(
  '/files/:id',
  route((req) => filesService.discard(me(req), uuidParam(req))),
);
