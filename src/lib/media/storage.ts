import 'server-only';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { del, get, put } from '@vercel/blob';
import { HttpError } from '@/lib/http';

const allowed = {
  image: ['image/jpeg','image/png','image/webp','image/avif','image/gif','image/bmp','image/heic','image/heif'],
  video: ['video/mp4','video/webm','video/quicktime'],
  resource: ['application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
} as const;

function safeExtension(file: File, kind: keyof typeof allowed) {
  return path.extname(file.name).replace(/[^.a-zA-Z0-9]/g, '').slice(0, 10)
    || (kind === 'image' ? '.jpg' : kind === 'video' ? '.mp4' : '.bin');
}

async function saveToBlob(file: File, kind: 'image' | 'resource') {
  // Images are public website assets. Course resources must use a separate PRIVATE Blob store.
  const isPrivate = kind === 'resource';
  const token = (isPrivate
    ? process.env.PRIVATE_BLOB_READ_WRITE_TOKEN
    : process.env.BLOB_READ_WRITE_TOKEN)?.trim();
  if (!token) {
    throw new HttpError(503, isPrivate
      ? 'Private course-resource storage is not configured.'
      : 'Public image storage is not configured.');
  }

  const ext = safeExtension(file, kind).toLowerCase();
  const pathname = 'ayat-academy/' + kind + '/' + randomBytes(18).toString('hex') + ext;

  try {
    const blob = await put(pathname, file, {
      access: isPrivate ? 'private' : 'public',
      token,
      contentType: file.type,
      addRandomSuffix: false,
    });

    return {
      url: blob.url,
      assetId: 'blob:' + blob.url,
      provider: 'vercel-blob',
    };
  } catch {
    throw new HttpError(502, 'Unable to upload file to Vercel Blob.');
  }
}

async function hasValidSignature(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.slice(start, start + length));
  switch (file.type) {
    case 'image/jpeg': return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'image/png': return ascii(0, 8) === '\x89PNG\r\n\x1a\n';
    case 'image/webp': return ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP';
    case 'image/gif': return ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a';
    case 'image/bmp': return ascii(0, 2) === 'BM';
    case 'image/avif':
    case 'image/heic':
    case 'image/heif': {
      const brand = ascii(8, 4);
      return ascii(4, 4) === 'ftyp' && ['avif', 'avis', 'heic', 'heix', 'hevc', 'mif1', 'msf1'].includes(brand);
    }
    case 'application/pdf': return ascii(0, 5) === '%PDF-';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
    default: return false;
  }
}

export async function saveMedia(file: File, kind: keyof typeof allowed) {
  if (!(allowed[kind] as readonly string[]).includes(file.type)) {
    throw new HttpError(415, 'This file type is not supported.');
  }
  if (!(await hasValidSignature(file))) {
    throw new HttpError(415, 'The uploaded file content does not match its declared file type.');
  }

  const max = kind === 'video' ? 250 * 1024 * 1024 : 12 * 1024 * 1024;
  if (file.size <= 0 || file.size > max) {
    throw new HttpError(
      413,
      kind === 'video'
        ? 'Video is too large.'
        : kind === 'image'
          ? 'Image is too large. Please use an image under 12 MB.'
          : 'File is too large.',
    );
  }

  // Production videos use the dedicated Mux direct-upload flow.
  if (kind === 'video') {
    throw new HttpError(400, 'Lesson videos must be uploaded through the secure Mux uploader.');
  }

  // Production images/resources belong in Vercel Blob, regardless of MEDIA_PROVIDER=mux.
  if (process.env.NODE_ENV === 'production' || (kind === 'resource' ? process.env.PRIVATE_BLOB_READ_WRITE_TOKEN : process.env.BLOB_READ_WRITE_TOKEN)) {
    return saveToBlob(file, kind);
  }

  // Local fallback keeps development convenient when Blob credentials are absent.
  const ext = safeExtension(file, kind);
  const name = randomBytes(18).toString('hex') + ext.toLowerCase();
  const dir = path.join(process.cwd(), 'public', 'uploads', kind);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), Buffer.from(await file.arrayBuffer()));
  return {
    url: '/uploads/' + kind + '/' + name,
    assetId: 'local-dev:' + kind + ':' + name,
    provider: 'local-dev',
  };
}


export function blobUrlFromRef(value?: string | null) {
  if (!value) return null;
  const candidate = value.startsWith('blob:') ? value.slice(5) : value;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' &&
      url.hostname.endsWith('.blob.vercel-storage.com') &&
      !url.username && !url.password && !url.port
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function isPrivateBlobUrl(value: string) {
  const url = blobUrlFromRef(value);
  return Boolean(url && new URL(url).hostname.includes('.private.blob.vercel-storage.com'));
}

/** Fetch a Blob through its matching store token; never expose private resource URLs directly. */
export async function getBlobAsset(value?: string | null) {
  const url = blobUrlFromRef(value);
  if (!url) return null;

  const isPrivate = isPrivateBlobUrl(url);
  const token = (isPrivate
    ? process.env.PRIVATE_BLOB_READ_WRITE_TOKEN
    : process.env.BLOB_READ_WRITE_TOKEN)?.trim();
  if (!token) {
    throw new HttpError(503, isPrivate
      ? 'Private course-resource storage is not configured.'
      : 'Public image storage is not configured.');
  }

  return get(url, { access: isPrivate ? 'private' : 'public', token });
}

export async function deleteBlobAsset(value?: string | null) {
  const url = blobUrlFromRef(value);
  if (!url) return false;

  const isPrivate = isPrivateBlobUrl(url);
  const token = (isPrivate
    ? process.env.PRIVATE_BLOB_READ_WRITE_TOKEN
    : process.env.BLOB_READ_WRITE_TOKEN)?.trim();
  if (!token) throw new HttpError(503, 'The required Blob storage token is not configured.');

  try {
    await del(url, { token });
    return true;
  } catch {
    throw new HttpError(502, 'Unable to delete file from Vercel Blob.');
  }
}
