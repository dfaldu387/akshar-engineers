import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { ChatEvent, ChatHome, ChatMessage, ChatMessagePage } from '@akshar/shared';
import { allCompanies } from '../../database/companies.js';
import { db, runInCompany } from '../../database/db.js';
import {
  app,
  createUser,
  permissionIds,
  resetDatabase,
  roleIdBySlug,
  STRONG_PW,
  superAdminClient,
  TestClient,
} from '../../test/helpers.js';
import { huddlesService } from './chat.huddles.js';
import { runDueChatWork } from './chat.scheduler.js';

const C = '/api/v1/chat';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let boss: TestClient;
let bossId: string;
const clients: Record<string, TestClient> = {};
const ids: Record<string, string> = {};
let general: string;

const home = async (c: TestClient) => (await c.get(`${C}/home`)).body.data as ChatHome;
const conversation = async (c: TestClient, id: string) => (await home(c)).conversations.find((x) => x.id === id);
const page = async (c: TestClient, id: string, query = '') =>
  (await c.get(`${C}/channels/${id}/messages${query}`)).body.data as ChatMessagePage;
async function say(c: TestClient, channelId: string, body: string, more: object = {}): Promise<ChatMessage> {
  const res = await c.post(`${C}/channels/${channelId}/messages`, { body, ...more });
  if (res.status !== 201) throw new Error(`send failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}
async function makeChannel(c: TestClient, name: string, more: object = {}): Promise<string> {
  const res = await c.post(`${C}/channels`, { name, ...more });
  if (res.status !== 201) throw new Error(`channel failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.id;
}

beforeAll(async () => {
  bossId = (await resetDatabase()).superAdminId;
  boss = await superAdminClient();
  // `mute` may sign in but has a role without any chat permission.
  const role = await boss.post('/api/v1/roles', {
    name: 'No Chat',
    permissionIds: await permissionIds(['dashboard.view']),
  });
  expect(role.status).toBe(201);
  const people: Array<[string, string]> = [
    ['mgr', await roleIdBySlug('manager')],
    ['asha', await roleIdBySlug('staff')],
    ['ravi', await roleIdBySlug('staff')],
    ['mute', role.body.data.id],
  ];
  for (const [name, roleId] of people) {
    ids[name] = (await createUser(boss, { email: `${name}@test.local`, roleIds: [roleId] })).id;
    clients[name] = new TestClient();
    await clients[name]!.login(`${name}@test.local`, STRONG_PW);
  }
  for (const c of [boss, clients.mgr!, clients.asha!, clients.ravi!]) await home(c);
  general = (await home(boss)).conversations.find((x) => x.isGeneral)!.id;
});

describe('chat access', () => {
  it('needs a sign-in and the chat permission', async () => {
    expect((await new TestClient().get(`${C}/home`)).status).toBe(401);
    expect((await clients.mute!.get(`${C}/home`)).status).toBe(403);
    expect((await clients.mute!.get(`${C}/stream`)).status).toBe(403);
  });

  it('puts everyone in #general and marks who can use the chat', async () => {
    const h = await home(clients.asha!);
    expect(h.conversations).toHaveLength(1);
    expect(h.conversations[0]).toMatchObject({ name: 'general', isGeneral: true, unread: 0 });
    expect(h.users.find((u) => u.id === ids.mute)?.isActive).toBe(false);
    expect(h.users.find((u) => u.id === ids.ravi)?.isActive).toBe(true);
  });

  it('keeps #general open and complete', async () => {
    expect((await clients.asha!.delete(`${C}/channels/${general}/members/${ids.asha}`)).status).toBe(409);
    expect((await boss.patch(`${C}/channels/${general}`, { isArchived: true })).status).toBe(409);
    expect((await boss.patch(`${C}/channels/${general}`, { name: 'news' })).status).toBe(409);
  });
});

describe('channels', () => {
  it('only lets people with the permission create one, and refuses a used or unusable name', async () => {
    expect((await clients.asha!.post(`${C}/channels`, { name: 'mine' })).status).toBe(403);
    const id = await makeChannel(clients.mgr!, '#Shop Floor');
    const detail = await clients.asha!.get(`${C}/channels/${id}`);
    expect(detail.body.data).toMatchObject({ name: 'shop-floor', isMember: false, memberIds: [ids.mgr] });
    expect((await boss.post(`${C}/channels`, { name: 'shop floor' })).status).toBe(409);
    expect((await boss.post(`${C}/channels`, { name: 'a/b' })).status).toBe(400);
    expect((await boss.post(`${C}/channels`, { name: 'માલ-ખરીદી' })).status).toBe(201);
  });

  it('lets people join, write and leave a public channel, but not write before joining', async () => {
    const id = await makeChannel(clients.mgr!, 'dispatch');
    expect((await clients.asha!.post(`${C}/channels/${id}/messages`, { body: 'hi' })).status).toBe(403);
    expect((await clients.asha!.post(`${C}/channels/${id}/join`)).status).toBe(200);
    await say(clients.asha!, id, 'truck is here');
    expect((await clients.asha!.delete(`${C}/channels/${id}/members/${ids.asha}`)).status).toBe(200);
    expect(await conversation(clients.asha!, id)).toBeUndefined();
    const texts = (await page(clients.mgr!, id)).messages.map((m) => m.body);
    expect(texts).toEqual(['created this channel', 'joined the channel', 'truck is here', 'left the channel']);
  });

  it('hides a private channel from everyone outside it, whatever their role', async () => {
    const id = await makeChannel(clients.mgr!, 'salaries', { isPrivate: true, memberIds: [ids.asha] });
    const m = await say(clients.mgr!, id, 'secret figure 4711');
    for (const c of [boss, clients.ravi!]) {
      expect((await c.get(`${C}/channels/${id}`)).status).toBe(404);
      expect((await c.get(`${C}/channels/${id}/messages`)).status).toBe(404);
      expect((await c.get(`${C}/messages/${m.id}`)).status).toBe(404);
      expect((await c.get(`${C}/messages/${m.id}/thread`)).status).toBe(404);
      expect((await c.delete(`${C}/messages/${m.id}`)).status).toBe(404);
      expect((await c.post(`${C}/channels/${id}/join`)).status).toBe(404);
      expect((await c.get(`${C}/search?q=4711`)).body.data).toEqual([]);
      const listed = (await c.get(`${C}/channels`)).body.data as Array<{ id: string }>;
      expect(listed.some((x) => x.id === id)).toBe(false);
    }
    expect((await clients.asha!.get(`${C}/search?q=4711`)).body.data).toHaveLength(1);
    const log = await db.execute(sql`select 1 from activity_logs where metadata::text like '%salaries%'`);
    expect(log.rows).toHaveLength(0);
  });

  it('stops access as soon as someone is removed', async () => {
    const id = await makeChannel(clients.mgr!, 'audit', { isPrivate: true, memberIds: [ids.asha] });
    const m = await say(clients.mgr!, id, `look <@${ids.asha}>`);
    await clients.asha!.put(`${C}/messages/${m.id}/saved`, { on: true });
    expect((await clients.asha!.delete(`${C}/channels/${id}/members/${ids.mgr}`)).status).toBe(403);
    expect((await clients.mgr!.delete(`${C}/channels/${id}/members/${ids.asha}`)).status).toBe(200);
    expect((await clients.asha!.get(`${C}/channels/${id}/messages`)).status).toBe(404);
    expect((await clients.asha!.get(`${C}/saved`)).body.data).toEqual([]);
    const activity = (await clients.asha!.get(`${C}/activity`)).body.data as Array<{ message: ChatMessage }>;
    expect(activity.some((a) => a.message.id === m.id)).toBe(false);
    // The last member cannot leave a private channel, since nobody could open it again.
    expect((await clients.mgr!.delete(`${C}/channels/${id}/members/${ids.mgr}`)).status).toBe(409);
  });

  it('refuses writing in an archived channel until it is reopened', async () => {
    const id = await makeChannel(clients.mgr!, 'old-project');
    await clients.asha!.post(`${C}/channels/${id}/join`);
    expect((await clients.asha!.patch(`${C}/channels/${id}`, { isArchived: true })).status).toBe(403);
    expect((await clients.asha!.patch(`${C}/channels/${id}`, { topic: 'wrap up' })).status).toBe(200);
    expect((await clients.mgr!.patch(`${C}/channels/${id}`, { isArchived: true })).status).toBe(200);
    expect((await clients.mgr!.post(`${C}/channels/${id}/messages`, { body: 'x' })).status).toBe(409);
    expect((await clients.mgr!.patch(`${C}/channels/${id}`, { isArchived: false })).status).toBe(200);
    await say(clients.mgr!, id, 'back again');
  });

  it('does not add people who cannot use the chat', async () => {
    const res = await clients.mgr!.post(`${C}/channels`, { name: 'wrong', memberIds: [ids.mute] });
    expect(res.status).toBe(400);
  });
});

describe('direct messages', () => {
  it('keeps one conversation per set of people and shows it to the other once written in', async () => {
    const open = (c: TestClient, who: string[]) => c.post(`${C}/direct`, { memberIds: who });
    const first = (await open(clients.asha!, [ids.ravi!])).body.data.id as string;
    expect((await open(clients.ravi!, [ids.asha!])).body.data.id).toBe(first);
    await clients.ravi!.patch(`${C}/channels/${first}/prefs`, { hidden: true });
    expect((await conversation(clients.ravi!, first))?.hidden).toBe(true);
    await say(clients.asha!, first, 'lunch?');
    expect(await conversation(clients.ravi!, first)).toMatchObject({ hidden: false, unread: 1, others: [ids.asha] });
    expect((await boss.get(`${C}/channels/${first}/messages`)).status).toBe(404);

    const group = (await open(clients.asha!, [ids.ravi!, ids.mgr!])).body.data.id;
    expect(group).not.toBe(first);
    const self = (await open(clients.asha!, [])).body.data;
    expect(self.memberIds).toEqual([ids.asha]);
    expect((await open(clients.asha!, [ids.mute!])).status).toBe(400);
  });
});

describe('messages', () => {
  it('counts unread messages and mentions, and clears them when read', async () => {
    const id = await makeChannel(clients.mgr!, 'unread', { memberIds: [ids.asha, ids.ravi] });
    await say(clients.mgr!, id, 'one');
    const two = await say(clients.mgr!, id, `two <@${ids.asha}>`);
    expect(two.mentions).toEqual([ids.asha]);
    const three = await say(clients.mgr!, id, 'all <!channel>');
    expect(await conversation(clients.asha!, id)).toMatchObject({ unread: 3, mentions: 2 });
    expect(await conversation(clients.ravi!, id)).toMatchObject({ unread: 3, mentions: 1 });
    expect(await conversation(clients.mgr!, id)).toMatchObject({ unread: 0 });
    await clients.asha!.post(`${C}/channels/${id}/read`, { seq: three.seq });
    expect(await conversation(clients.asha!, id)).toMatchObject({ unread: 0, mentions: 0 });
    await clients.asha!.post(`${C}/channels/${id}/read`, { seq: two.seq });
    expect((await conversation(clients.asha!, id))?.unread).toBe(0);
    await clients.asha!.post(`${C}/channels/${id}/read`, { seq: two.seq, unread: true });
    expect((await conversation(clients.asha!, id))?.unread).toBe(1);
    const activity = (await clients.asha!.get(`${C}/activity`)).body.data;
    expect(activity[0]).toMatchObject({ type: 'mention', message: { id: three.id } });
  });

  it('pages through a long conversation in both directions without gaps', async () => {
    const id = await makeChannel(clients.mgr!, 'long');
    await db.execute(sql`insert into chat_messages (channel_id, author_id, body)
      select ${id}, ${ids.mgr}, 'line ' || n from generate_series(1, 120) n`);
    const last = await page(clients.mgr!, id);
    expect(last.messages).toHaveLength(50);
    expect(last.messages.at(-1)!.body).toBe('line 120');
    expect(last).toMatchObject({ hasOlder: true, hasNewer: false });
    const before = await page(clients.mgr!, id, `?before=${last.messages[0]!.seq}`);
    expect(before.messages.at(-1)!.body).toBe('line 70');
    const target = before.messages.find((m) => m.body === 'line 40')!;
    const around = await page(clients.mgr!, id, `?around=${target.id}`);
    expect(around.messages.some((m) => m.id === target.id)).toBe(true);
    expect(around).toMatchObject({ hasNewer: true });
    const after = await page(clients.mgr!, id, `?after=${around.messages.at(-1)!.seq}`);
    expect(after.messages[0]!.seq).toBe(around.messages.at(-1)!.seq + 1);
    expect(after.hasNewer).toBe(false);
  });

  it('lets only the author edit, and only the author or a moderator delete', async () => {
    const m = await say(clients.asha!, general, 'tpyo');
    expect((await boss.patch(`${C}/messages/${m.id}`, { body: 'x' })).status).toBe(403);
    expect((await clients.asha!.patch(`${C}/messages/${m.id}`, { body: ' ' })).status).toBe(400);
    const edited = await clients.asha!.patch(`${C}/messages/${m.id}`, { body: 'typo' });
    expect(edited.body.data).toMatchObject({ body: 'typo' });
    expect(edited.body.data.editedAt).not.toBeNull();
    expect((await clients.ravi!.delete(`${C}/messages/${m.id}`)).status).toBe(403);
    expect((await boss.delete(`${C}/messages/${m.id}`)).status).toBe(200);
    expect((await page(boss, general)).messages.some((x) => x.id === m.id)).toBe(false);
    const { rows } = await db.execute(sql`select body from chat_messages where id = ${m.id}`);
    expect(rows[0]).toEqual({ body: '' });
    expect((await clients.asha!.patch(`${C}/messages/${m.id}`, { body: 'again' })).status).toBe(404);
  });

  it('adds and takes back reactions, and refuses text as an emoji', async () => {
    const m = await say(clients.asha!, general, 'done');
    const react = (c: TestClient, emoji: string, on: boolean) =>
      c.put(`${C}/messages/${m.id}/reactions`, { emoji, on });
    for (const e of ['👍', '❤️', '🇮🇳', '👨‍👩‍👧']) expect((await react(clients.ravi!, e, true)).status).toBe(200);
    await react(clients.ravi!, '👍', true);
    await react(boss, '👍', true);
    await react(clients.ravi!, '❤️', false);
    const { reactions } = (await boss.get(`${C}/messages/${m.id}`)).body.data as ChatMessage;
    expect(reactions[0]).toEqual({ emoji: '👍', userIds: [ids.ravi, bossId] });
    expect(reactions).toHaveLength(3);
    for (const bad of ['ok', '1', 'a👍', '']) expect((await react(boss, bad, true)).status).toBe(400);
  });

  it('pins and saves', async () => {
    const m = await say(clients.asha!, general, 'gate code changes Monday');
    await clients.ravi!.put(`${C}/messages/${m.id}/pin`, { on: true });
    expect((await boss.get(`${C}/channels/${general}/pins`)).body.data[0]).toMatchObject({
      id: m.id,
      pinnedBy: ids.ravi,
    });
    await clients.ravi!.put(`${C}/messages/${m.id}/pin`, { on: false });
    expect((await boss.get(`${C}/channels/${general}/pins`)).body.data).toEqual([]);
    await clients.ravi!.put(`${C}/messages/${m.id}/saved`, { on: true });
    expect((await home(clients.ravi!)).savedIds).toEqual([m.id]);
    expect((await home(clients.asha!)).savedIds).toEqual([]);
  });

  it('searches by text, author and date, and treats % as a character', async () => {
    await say(clients.ravi!, general, 'yield is 95% on S-1269');
    const search = async (q: string) => (await boss.get(`${C}/search?${q}`)).body.data as ChatMessage[];
    expect(await search(`q=${encodeURIComponent('95%')}`)).toHaveLength(1);
    expect(await search(`q=s-1269&from=${ids.asha}`)).toHaveLength(0);
    expect(await search(`q=s-1269&from=${ids.ravi}&channelId=${general}`)).toHaveLength(1);
    expect(await search('q=s-1269&until=2020-01-01')).toHaveLength(0);
    expect(await search('q=s-1269&hasFile=true')).toHaveLength(0);
  });
});

describe('threads', () => {
  it('follows, counts and reads replies apart from the channel', async () => {
    const root = await say(clients.asha!, general, 'which die for 25 FB?');
    await clients.asha!.post(`${C}/channels/${general}/read`, { seq: root.seq });
    const reply = await say(clients.ravi!, general, `die 14 <@${ids.mgr}>`, { parentId: root.id });
    expect((await conversation(clients.asha!, general))?.unread).toBe(0);
    expect((await home(clients.asha!)).unreadThreads).toBe(1);
    expect((await home(clients.mgr!)).unreadThreads).toBe(1);
    expect((await home(clients.ravi!)).unreadThreads).toBe(0);
    expect((await page(boss, general)).messages.find((m) => m.id === root.id)).toMatchObject({
      replyCount: 1,
      replyUserIds: [ids.ravi],
    });
    expect((await page(boss, general)).messages.some((m) => m.id === reply.id)).toBe(false);
    const threads = (await clients.asha!.get(`${C}/threads`)).body.data;
    expect(threads[0]).toMatchObject({ unread: 1, root: { id: root.id }, lastReply: { id: reply.id } });
    await clients.asha!.post(`${C}/messages/${root.id}/thread/read`, { seq: reply.seq });
    expect((await home(clients.asha!)).unreadThreads).toBe(0);

    // Unfollowed threads stay quiet, even for the author of the first message.
    await clients.asha!.put(`${C}/messages/${root.id}/thread/follow`, { on: false });
    await say(clients.ravi!, general, 'or die 15', { parentId: root.id });
    expect((await home(clients.asha!)).unreadThreads).toBe(0);
    expect((await boss.post(`${C}/channels/${general}/messages`, { body: 'x', parentId: reply.id })).status).toBe(404);
  });

  it('can show a reply in the channel too, and keeps replies when the first message is deleted', async () => {
    const root = await say(clients.asha!, general, 'first');
    const reply = await say(clients.ravi!, general, 'for all', { parentId: root.id, broadcast: true });
    expect((await page(boss, general)).messages.some((m) => m.id === reply.id)).toBe(true);
    await clients.asha!.delete(`${C}/messages/${root.id}`);
    const shown = (await page(boss, general)).messages.find((m) => m.id === root.id);
    expect(shown).toMatchObject({ body: '', replyCount: 1 });
    expect((await boss.get(`${C}/messages/${root.id}/thread`)).body.data.replies).toHaveLength(1);
  });
});

describe('files', () => {
  const stored = () => (existsSync('test-uploads-private') ? readdirSync('test-uploads-private').length : 0);

  it('serves a file to people in the conversation only, and erases it with the message', async () => {
    const id = await makeChannel(clients.mgr!, 'drawings', { isPrivate: true, memberIds: [ids.asha] });
    const before = stored();
    const image = await clients.mgr!.upload(`${C}/channels/${id}/files`, 'file', PNG, 'આકૃતિ.png', 'image/png');
    const page1 = await clients.mgr!.upload(
      `${C}/channels/${id}/files`,
      'file',
      Buffer.from('<script>alert(1)</script>'),
      'x.png',
      'image/png',
    );
    expect(image.body.data).toMatchObject({ name: 'આકૃતિ.png', isImage: true });
    expect(page1.body.data.isImage).toBe(false);
    const fileIds = [image.body.data.id, page1.body.data.id];
    // Not sent yet: only the person who uploaded it can see it, and nobody else can attach it.
    expect((await clients.asha!.get(`${C}/files/${fileIds[0]}`)).status).toBe(404);
    expect((await clients.asha!.post(`${C}/channels/${id}/messages`, { fileIds })).status).toBe(400);
    const m = await say(clients.mgr!, id, '', { fileIds });
    expect(m.files).toHaveLength(2);

    const seen = await clients.asha!.get(`${C}/files/${fileIds[0]}`);
    expect(seen.status).toBe(200);
    expect(seen.headers['content-type']).toBe('image/png');
    const script = await clients.asha!.get(`${C}/files/${fileIds[1]}`);
    expect(script.headers['content-type']).toBe('application/octet-stream');
    expect(script.headers['content-disposition']).toMatch(/^attachment/);
    expect((await boss.get(`${C}/files/${fileIds[0]}`)).status).toBe(404);
    expect((await new TestClient().get(`${C}/files/${fileIds[0]}`)).status).toBe(401);

    expect((await clients.asha!.get(`${C}/channels/${id}/files`)).body.data).toHaveLength(1);
    expect(stored()).toBe(before + 2);
    await clients.mgr!.delete(`${C}/messages/${m.id}`);
    expect(stored()).toBe(before);
    expect((await clients.asha!.get(`${C}/files/${fileIds[0]}`)).status).toBe(404);
  });

  it('keeps nothing of an upload that is refused or taken back', async () => {
    const before = stored();
    const id = await makeChannel(clients.mgr!, 'closed', { isPrivate: true });
    const refused = await clients.asha!.upload(`${C}/channels/${id}/files`, 'file', PNG, 'a.png', 'image/png');
    expect(refused.status).toBe(404);
    const added = await clients.mgr!.upload(`${C}/channels/${id}/files`, 'file', PNG, 'a.png', 'image/png');
    expect((await clients.asha!.delete(`${C}/files/${added.body.data.id}`)).status).toBe(200);
    expect(stored()).toBe(before + 1);
    await clients.mgr!.delete(`${C}/files/${added.body.data.id}`);
    expect(stored()).toBe(before);
  });
});

describe('scheduled messages and reminders', () => {
  it('sends a message once when it is due, and keeps the reason when it cannot', async () => {
    const id = await makeChannel(clients.mgr!, 'later', { memberIds: [ids.asha] });
    const past = await clients.asha!.post(`${C}/channels/${id}/messages`, {
      body: 'x',
      sendAt: '2020-01-01T00:00:00Z',
    });
    expect(past.status).toBe(400);
    const sendAt = new Date(Date.now() + 3_600_000).toISOString();
    await clients.asha!.post(`${C}/channels/${id}/messages`, { body: 'good morning', sendAt });
    await clients.asha!.post(`${C}/channels/${general}/messages`, { body: 'cancelled', sendAt });
    const list = (await clients.asha!.get(`${C}/scheduled`)).body.data as Array<{ id: string; body: string }>;
    expect(list).toHaveLength(2);
    const other = list.find((s) => s.body === 'cancelled')!;
    expect((await clients.ravi!.delete(`${C}/scheduled/${other.id}`)).status).toBe(404);
    await clients.asha!.delete(`${C}/scheduled/${other.id}`);
    await runDueChatWork();
    expect((await page(clients.mgr!, id)).messages.some((m) => m.body === 'good morning')).toBe(false);

    await db.execute(sql`update chat_scheduled set send_at = now() - interval '1 minute'`);
    await Promise.all([runDueChatWork(), runDueChatWork()]);
    const sent = (await page(clients.mgr!, id)).messages.filter((m) => m.body === 'good morning');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.authorId).toBe(ids.asha);

    await clients.asha!.post(`${C}/channels/${id}/messages`, { body: 'too late', sendAt });
    await clients.mgr!.patch(`${C}/channels/${id}`, { isArchived: true });
    await db.execute(sql`update chat_scheduled set send_at = now() - interval '1 minute'`);
    await runDueChatWork();
    await runDueChatWork();
    expect((await clients.asha!.get(`${C}/scheduled`)).body.data).toMatchObject([
      { body: 'too late', error: 'This channel is archived' },
    ]);
  });

  it('counts a reminder once its time has come', async () => {
    const m = await say(clients.mgr!, general, 'call the transporter');
    await clients.asha!.put(`${C}/messages/${m.id}/saved`, {
      on: true,
      remindAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect((await home(clients.asha!)).dueReminders).toBe(0);
    await db.execute(sql`update chat_saved set remind_at = now() - interval '1 minute' where message_id = ${m.id}`);
    expect((await home(clients.asha!)).dueReminders).toBe(1);
    await clients.asha!.put(`${C}/messages/${m.id}/saved`, { on: false });
    expect((await home(clients.asha!)).dueReminders).toBe(0);
  });
});

describe('live connection', () => {
  let server: Server;
  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
  });
  afterAll(() => server.close());

  async function listen(c: TestClient) {
    const abort = new AbortController();
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${C}/stream`;
    const res = await fetch(url, { headers: { Cookie: c.cookieHeader }, signal: abort.signal });
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    const events: ChatEvent[] = [];
    const reading = (async () => {
      let rest = '';
      const decoder = new TextDecoder();
      for await (const chunk of res.body!) {
        const parts = (rest + decoder.decode(chunk as Uint8Array, { stream: true })).split('\n\n');
        rest = parts.pop()!;
        for (const p of parts) if (p.startsWith('data: ')) events.push(JSON.parse(p.slice(6)));
      }
    })().catch(() => undefined);
    return {
      events,
      until: (test: (e: ChatEvent) => boolean) => expect.poll(() => events.some(test), { timeout: 5000 }).toBe(true),
      close: async () => {
        abort.abort();
        await reading;
      },
    };
  }

  it('delivers messages, typing and presence to the members and to nobody else', async () => {
    const id = await makeChannel(clients.mgr!, 'live', { isPrivate: true, memberIds: [ids.asha] });
    const asha = await listen(clients.asha!);
    const ravi = await listen(clients.ravi!);
    await asha.until((e) => e.type === 'presence' && e.userId === ids.ravi && e.presence === 'active');
    expect((await home(boss)).users.find((u) => u.id === ids.asha)?.presence).toBe('active');

    await clients.mgr!.post(`${C}/channels/${id}/typing`);
    const m = await say(clients.mgr!, id, 'hello <!here>');
    // Online people are mentioned by @here, the others are not.
    expect(m.mentions).toEqual([ids.asha]);
    await asha.until((e) => e.type === 'message' && e.isNew && e.message.id === m.id);
    expect(asha.events.some((e) => e.type === 'typing' && e.userId === ids.mgr)).toBe(true);

    await clients.mgr!.delete(`${C}/messages/${m.id}`);
    await asha.until((e) => e.type === 'message' && !e.isNew && e.message.deletedAt !== null);

    const open = await say(clients.mgr!, general, 'to everyone');
    await ravi.until((e) => e.type === 'message' && e.message.id === open.id);
    expect(ravi.events.some((e) => 'channelId' in e && e.channelId === id)).toBe(false);
    expect(ravi.events.some((e) => e.type === 'message' && e.message.channelId === id)).toBe(false);

    await clients.asha!.put(`${C}/idle`, { idle: true });
    await ravi.until((e) => e.type === 'presence' && e.userId === ids.asha && e.presence === 'away');
    await asha.close();
    await ravi.close();
  });

  it('runs a huddle: rings, passes signals between its windows and writes down how it went', async () => {
    const session = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const state = (n: number, more: object = {}) => ({
      session: session(n),
      muted: false,
      camera: false,
      sharing: false,
      handRaised: false,
      ...more,
    });
    const dm = (await clients.mgr!.post(`${C}/direct`, { memberIds: [ids.asha] })).body.data.id as string;
    const H = `${C}/channels/${dm}/huddle`;
    const asha = await listen(clients.asha!);
    const ravi = await listen(clients.ravi!);

    const started = await clients.mgr!.post(H, state(1));
    expect(started.body.data).toMatchObject({ huddle: { members: [{ userId: ids.mgr }] }, iceServers: [] });
    await asha.until((e) => e.type === 'huddle-ring' && e.userId === ids.mgr);
    // Until she joins it counts like a missed call.
    await expect.poll(async () => (await conversation(clients.asha!, dm))?.unread).toBe(1);
    expect((await home(clients.asha!)).huddles).toHaveLength(1);
    // Nobody outside the conversation can see it or get in.
    expect((await home(clients.ravi!)).huddles).toEqual([]);
    expect((await clients.ravi!.post(H, state(3))).status).toBe(404);
    expect((await clients.ravi!.post(`${H}/decline`)).status).toBe(404);
    const signal = { session: session(2), to: session(1), data: 'x' };
    expect((await clients.asha!.post(`${H}/signal`, signal)).status).toBe(404);

    expect((await clients.asha!.post(H, state(2))).body.data.huddle.members).toHaveLength(2);
    await expect.poll(async () => (await conversation(clients.asha!, dm))?.unread).toBe(0);
    await clients.mgr!.post(`${H}/signal`, { session: session(1), to: session(2), data: 'offer' });
    await asha.until((e) => e.type === 'huddle-signal' && e.from === session(1) && e.data === 'offer');
    // A window cannot speak for another one.
    expect((await clients.asha!.post(`${H}/signal`, { ...signal, session: session(1) })).status).toBe(409);

    // The last one to share takes over the screen.
    await clients.mgr!.put(H, state(1, { sharing: true }));
    const shared = await clients.asha!.put(H, state(2, { sharing: true, muted: true }));
    expect(shared.body.data.huddle.members).toMatchObject([{ sharing: false }, { sharing: true, muted: true }]);
    expect((await clients.asha!.put(H, state(4))).status).toBe(409);
    expect((await clients.mgr!.post(`${H}/reaction`, { emoji: '🎉' })).status).toBe(200);
    await asha.until((e) => e.type === 'huddle-reaction' && e.emoji === '🎉');
    expect((await clients.mgr!.post(`${H}/ring`, { memberIds: [ids.ravi] })).status).toBe(400);

    await clients.asha!.post(`${H}/leave`, { session: session(9) });
    expect((await home(clients.asha!)).huddles[0]!.members).toHaveLength(2);
    await clients.asha!.post(`${H}/leave`, { session: session(2) });
    await clients.mgr!.post(`${H}/leave`, { session: session(1) });
    await asha.until((e) => e.type === 'huddle' && e.huddle === null);
    const note = (await page(clients.asha!, dm)).messages.at(-1)!;
    expect(note).toMatchObject({ kind: 'huddle', authorId: ids.mgr });
    expect(note.body).toBe(`started a huddle. It lasted less than a minute, with <@${ids.asha}>`);
    expect(ravi.events.some((e) => e.type.startsWith('huddle'))).toBe(false);
    await asha.close();
    await ravi.close();
  });

  it('ends huddles that nobody is in any more', async () => {
    const id = await makeChannel(clients.mgr!, 'huddles', { memberIds: [ids.asha, ids.ravi] });
    const H = `${C}/channels/${id}/huddle`;
    const other = `${C}/channels/${general}/huddle`;
    const join = (c: TestClient, url: string) =>
      c.post(url, { session: crypto.randomUUID(), muted: false, camera: false, sharing: false, handRaised: false });
    const inside = async (c: TestClient, channelId: string) =>
      (await home(c)).huddles.find((h) => h.channelId === channelId)?.members.map((m) => m.userId);
    for (const name of ['mgr', 'asha', 'ravi']) await join(clients[name]!, H);
    // Joining another one leaves the first.
    await join(clients.ravi!, other);
    expect(await inside(boss, general)).toEqual([ids.ravi]);
    expect(await inside(clients.mgr!, id)).toEqual([ids.mgr, ids.asha]);
    await clients.mgr!.delete(`${C}/channels/${id}/members/${ids.asha}`);
    expect(await inside(clients.mgr!, id)).toEqual([ids.mgr]);
    await clients.mgr!.patch(`${C}/channels/${id}`, { isArchived: true });
    expect((await join(clients.mgr!, H)).status).toBe(409);

    const [company] = await allCompanies();
    await runInCompany(company!, () => huddlesService.expire());
    expect(await inside(boss, general)).toEqual([ids.ravi]);
    await runInCompany(company!, () => huddlesService.expire(Date.now() + 200_000));
    expect((await home(boss)).huddles).toEqual([]);
    expect((await page(boss, general)).messages.at(-1)!.body).toBe('started a huddle. Nobody else joined');
  });
});
