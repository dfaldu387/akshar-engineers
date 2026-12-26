import { AsyncResource } from 'node:async_hooks';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from 'express';
import multer from 'multer';
import { env } from '../config/env.js';
import { errors } from './errors.js';
import { randomToken } from './crypto.js';

/** Folders under the upload directory, each served at `/uploads/<folder>/`. */
export type ImageFolder = 'avatars' | 'logos';

/** Multer keeps the file in memory; size is capped before the body is buffered to disk. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_AVATAR_BYTES, files: 1, fields: 0 },
});

/** Multer calls back from the upload stream, which would lose the company of the request; `bind` keeps it. */
export function imageUpload(field: string): RequestHandler {
  const single = upload.single(field);
  return (req, res, next) => single(req, res, AsyncResource.bind(next));
}

type DetectedImage = { ext: 'png' | 'jpg' | 'webp' };

/**
 * Identifies the image format from its magic bytes. The client-supplied
 * Content-Type and file name are ignored, so a renamed script cannot pass.
 */
export function detectImageType(buf: Buffer): DetectedImage | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: 'png' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp' };
  }
  return null;
}

/** Saves an uploaded image under a new random name and returns its address. */
export async function storeImage(
  folder: ImageFolder,
  ownerId: string,
  file: Express.Multer.File | undefined,
): Promise<string> {
  if (!file?.buffer?.length) throw errors.validation('Choose an image to upload');
  const detected = detectImageType(file.buffer);
  if (!detected) throw errors.unsupportedMedia('Only PNG, JPEG or WebP images are allowed');

  const dir = path.resolve(process.cwd(), env.UPLOAD_DIR, folder);
  await mkdir(dir, { recursive: true });
  const fileName = `${ownerId}-${randomToken(12)}.${detected.ext}`;
  await writeFile(path.join(dir, fileName), file.buffer, { mode: 0o644 });
  return `/uploads/${folder}/${fileName}`;
}

/** Deletes a previously stored image. Only paths we issued are touched. */
export async function removeImage(folder: ImageFolder, url: string | null): Promise<void> {
  if (!url?.startsWith(`/uploads/${folder}/`)) return;
  const fileName = path.basename(url);
  if (!/^[A-Za-z0-9_-]+\.(png|jpg|webp)$/.test(fileName)) return;
  await unlink(path.resolve(process.cwd(), env.UPLOAD_DIR, folder, fileName)).catch(() => undefined);
}
