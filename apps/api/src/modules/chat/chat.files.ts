import { AsyncResource } from 'node:async_hooks';
import { mkdir, open, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { Request, RequestHandler, Response } from 'express';
import { and, eq, isNull, lt } from 'drizzle-orm';
import multer from 'multer';
import type { ChatFile } from '@akshar/shared';
import { env } from '../../config/env.js';
import { db } from '../../database/db.js';
import { chatFiles } from '../../database/schema.js';
import { randomToken } from '../../utils/crypto.js';
import { errors } from '../../utils/errors.js';
import { detectImageType } from '../../utils/images.js';
import { joinedChannel, readChannel } from './chat.access.js';

/** Beside the upload folder, never inside it: that one is served to anyone who knows an address. */
const ROOT = `${path.resolve(process.cwd(), env.UPLOAD_DIR)}-private`;

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, done) => {
      mkdir(ROOT, { recursive: true }).then(
        () => done(null, ROOT),
        (err: Error) => done(err, ROOT),
      );
    },
    filename: (_req, _file, done) => done(null, randomToken(24)),
  }),
  defParamCharset: 'utf8',
  limits: { fileSize: env.MAX_CHAT_FILE_BYTES, files: 1, fields: 0 },
});

/** Multer calls back from the upload stream, which would lose the company of the request; `bind` keeps it. */
export const chatUpload: RequestHandler = (req, res, next) => upload.single('file')(req, res, AsyncResource.bind(next));

/** Recognises images by content; the name and type sent by the browser are not trusted. */
async function imageType(file: string): Promise<string | null> {
  const handle = await open(file);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0);
    const start = buffer.subarray(0, bytesRead);
    if (/^GIF8[79]a/.test(start.toString('latin1'))) return 'image/gif';
    const known = detectImageType(start);
    return known ? `image/${known.ext === 'jpg' ? 'jpeg' : known.ext}` : null;
  } finally {
    await handle.close();
  }
}

export async function eraseFiles(keys: string[]): Promise<void> {
  await Promise.all(
    keys.map((key) =>
      unlink(path.join(ROOT, path.basename(key))).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') console.error('[chat] could not delete a file', err.code);
      }),
    ),
  );
}

export const filesService = {
  async add(userId: string, channelId: string, file: Express.Multer.File | undefined): Promise<ChatFile> {
    if (!file) throw errors.validation('Choose a file');
    try {
      await joinedChannel(userId, channelId);
      if (file.size === 0) throw errors.validation('This file is empty');
      const [row] = await db
        .insert(chatFiles)
        .values({
          channelId,
          uploadedBy: userId,
          name:
            path
              .basename(file.originalname)
              .replace(/\p{Cc}/gu, '')
              .slice(-200) || 'file',
          size: file.size,
          imageType: await imageType(file.path),
          storageKey: file.filename,
        })
        .returning();
      return { id: row!.id, name: row!.name, size: row!.size, isImage: row!.imageType !== null };
    } catch (err) {
      await eraseFiles([file.filename]);
      throw err;
    }
  },

  /** Takes back a file that was added to a message but not sent. */
  async discard(userId: string, id: string): Promise<void> {
    const rows = await db
      .delete(chatFiles)
      .where(and(eq(chatFiles.id, id), eq(chatFiles.uploadedBy, userId), isNull(chatFiles.messageId)))
      .returning();
    await eraseFiles(rows.map((r) => r.storageKey));
  },

  /** Removes files that were added to a message which was never sent. */
  async discardOld(): Promise<void> {
    const rows = await db
      .delete(chatFiles)
      .where(and(isNull(chatFiles.messageId), lt(chatFiles.createdAt, new Date(Date.now() - 24 * 3_600_000))))
      .returning();
    await eraseFiles(rows.map((r) => r.storageKey));
  },

  async send(req: Request, res: Response, id: string): Promise<void> {
    const userId = req.auth!.adminId;
    const [file] = await db.select().from(chatFiles).where(eq(chatFiles.id, id)).limit(1);
    if (!file || (!file.messageId && file.uploadedBy !== userId)) throw errors.notFound('File');
    await readChannel(userId, file.channelId);
    const inline = file.imageType && req.query.download === undefined;
    res.attachment(file.name);
    if (inline) res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Type', file.imageType ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    // Asked again each time, so that someone who left the channel does not keep access.
    await new Promise<void>((resolve, reject) => {
      res.sendFile(
        file.storageKey,
        { root: ROOT, cacheControl: false, headers: { 'Cache-Control': 'private, no-cache' } },
        (err) => {
          const code = (err as NodeJS.ErrnoException | undefined)?.code;
          if (!err || res.headersSent || code === 'ECONNABORTED') resolve();
          else reject(code === 'ENOENT' ? errors.notFound('File') : err);
        },
      );
    });
  },
};
