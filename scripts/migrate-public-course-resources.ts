import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { del, put } from '@vercel/blob';
import { connectDB } from '@/lib/db/connect';
import { Lesson } from '@/lib/db/models/courses';

const APPLY = process.argv.includes('--apply');
const MAX_BYTES = 12 * 1024 * 1024;
const PRIVATE_TOKEN = process.env.PRIVATE_BLOB_READ_WRITE_TOKEN?.trim();
const PUBLIC_TOKEN = process.env.BLOB_READ_WRITE_TOKEN?.trim();

async function readLimited(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error('Resource exceeds the 12 MB migration limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size);
}

function publicBlobUrl(value: string) {
  const candidate = value.startsWith('blob:') ? value.slice(5) : value;
  try {
    const url = new URL(candidate);
    if (
      url.protocol !== 'https:' ||
      !url.hostname.endsWith('.blob.vercel-storage.com') ||
      url.hostname.includes('.private.blob.vercel-storage.com') ||
      url.port || url.username || url.password
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function extensionFor(url: string, contentType: string) {
  const fromUrl = path.extname(new URL(url).pathname).toLowerCase();
  if (/^\.(pdf|jpe?g|png|webp|docx)$/.test(fromUrl)) return fromUrl;
  const byType: Record<string, string> = {
    'application/pdf': '.pdf',
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  };
  const ext = byType[contentType];
  if (!ext) throw new Error('Unsupported existing course-resource content type.');
  return ext;
}

async function main() {
  if (APPLY && (!PRIVATE_TOKEN || !PUBLIC_TOKEN)) {
    throw new Error('Both PRIVATE_BLOB_READ_WRITE_TOKEN and BLOB_READ_WRITE_TOKEN are required for --apply.');
  }

  await connectDB();
  const lessons = await Lesson.find({ 'resources.privateAssetId': /^blob:/ })
    .select('+resources.privateAssetId')
    .lean();

  let found = 0;
  let migrated = 0;
  let skipped = 0;
  let failed = 0;

  for (const lesson of lessons) {
    const resources = lesson.resources ?? [];
    for (let index = 0; index < resources.length; index++) {
      const ref = resources[index]?.privateAssetId;
      if (!ref?.startsWith('blob:')) continue;
      const url = publicBlobUrl(ref);
      if (!url) {
        skipped++;
        console.warn('SKIP invalid Blob reference', { lessonId: String(lesson._id), resourceIndex: index });
        continue;
      }
      if (new URL(url).hostname.includes('.private.blob.vercel-storage.com')) {
        skipped++;
        continue;
      }

      found++;
      if (!APPLY) {
        console.info('DRY RUN would migrate public resource', { lessonId: String(lesson._id), resourceIndex: index });
        continue;
      }

      let newUrl: string | null = null;
      try {
        const response = await fetch(url, { cache: 'no-store', redirect: 'error' });
        if (!response.ok || !response.body) {
          throw new Error('Could not read the existing public resource.');
        }
        const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim() || 'application/octet-stream';
        const bytes = await readLimited(response.body);
        if (bytes.byteLength === 0) throw new Error('Existing resource is empty.');

        const ext = extensionFor(url, contentType);
        const pathname = 'ayat-academy/resource/' + randomBytes(18).toString('hex') + ext;
        const uploaded = await put(pathname, bytes, {
          access: 'private',
          token: PRIVATE_TOKEN!,
          contentType,
          addRandomSuffix: false,
        });
        newUrl = uploaded.url;

        const field = `resources.${index}.privateAssetId`;
        const result = await Lesson.updateOne(
          { _id: lesson._id, [field]: ref },
          { $set: { [field]: 'blob:' + uploaded.url } },
        );
        if (result.modifiedCount !== 1) {
          await del(uploaded.url, { token: PRIVATE_TOKEN! }).catch(() => {});
          newUrl = null;
          throw new Error('Resource changed during migration; database reference was not updated.');
        }

        try {
          await del(url, { token: PUBLIC_TOKEN! });
        } catch {
          console.error('MIGRATED but old public blob deletion failed; remove it manually.', {
            lessonId: String(lesson._id),
            resourceIndex: index,
          });
        }

        migrated++;
        console.info('MIGRATED resource', { lessonId: String(lesson._id), resourceIndex: index });
      } catch (error) {
        failed++;
        if (newUrl) await del(newUrl, { token: PRIVATE_TOKEN! }).catch(() => {});
        console.error('FAILED resource migration', {
          lessonId: String(lesson._id),
          resourceIndex: index,
          reason: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
  }

  console.info('Course-resource migration summary', { mode: APPLY ? 'apply' : 'dry-run', found, migrated, skipped, failed });
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Course-resource migration aborted:', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
});
