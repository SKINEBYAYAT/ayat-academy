import mongoose from 'mongoose';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { del, list, put } from '@vercel/blob';
import { HttpError } from '@/lib/http';

const MAGIC = Buffer.from('AYATBKP1');
const EXCLUDED_COLLECTIONS = new Set([
  'sessions',
  'verificationcodes',
  'ratelimits',
  'trusteddevices',
  'examsubmissionlocks',
  'financemutationlocks',
]);

function serializeBson(value: unknown): unknown {
  if (value == null || typeof value !== 'object') return value;
  if (value instanceof Date) return { $date: value.toISOString() };
  if (Buffer.isBuffer(value)) return { $binary: value.toString('base64') };
  const bson = value as { _bsontype?: string; toHexString?: () => string; toString: () => string };
  if (bson._bsontype === 'ObjectId' && bson.toHexString) return { $oid: bson.toHexString() };
  if (bson._bsontype === 'Decimal128') return { $numberDecimal: bson.toString() };
  if (Array.isArray(value)) return value.map(serializeBson);
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) output[key] = serializeBson(item);
  return output;
}

function deserializeBson(value: unknown): unknown {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(deserializeBson);
  const record = value as Record<string, unknown>;
  if (typeof record.$oid === 'string') return new mongoose.Types.ObjectId(record.$oid);
  if (typeof record.$date === 'string') return new Date(record.$date);
  if (typeof record.$binary === 'string') return Buffer.from(record.$binary, 'base64');
  if (typeof record.$numberDecimal === 'string') return mongoose.Types.Decimal128.fromString(record.$numberDecimal);
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) output[key] = deserializeBson(item);
  return output;
}

function getEncryptionKey() {
  const value = process.env.BACKUP_ENCRYPTION_KEY?.trim() ?? '';
  if (!/^[a-f\d]{64}$/i.test(value)) throw new HttpError(503, 'Encrypted database backups are not configured.');
  return Buffer.from(value, 'hex');
}

export async function createEncryptedDatabaseBackup() {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  const uri = process.env.BACKUP_MONGODB_URI?.trim();
  if (!token) throw new HttpError(503, 'Backup storage is not configured.');
  if (!uri) throw new HttpError(503, 'Read-only backup database credentials are not configured.');
  const key = getEncryptionKey();
  const backupConnection = await mongoose.createConnection(uri).asPromise();

  try {
    const database = backupConnection.db;
    if (!database) throw new HttpError(503, 'Backup database connection is unavailable.');

    const names = (await database.listCollections({}, { nameOnly: true }).toArray())
      .map(collection => collection.name)
      .filter(name => !EXCLUDED_COLLECTIONS.has(name));

    const collections: Record<string, unknown[]> = {};
    for (const name of names) {
      const documents = await database.collection(name).find({}).toArray();
      collections[name] = documents.map(document => serializeBson(document));
    }

    const createdAt = new Date().toISOString();
    const payload = Buffer.from(JSON.stringify({ format: 'ayat-academy-backup-v1', createdAt, collections }));
    if (payload.length > 100 * 1024 * 1024) throw new HttpError(413, 'Database backup exceeds the 100 MB safety limit.');

    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
    const tag = cipher.getAuthTag();
    const file = Buffer.concat([MAGIC, iv, tag, encrypted]);

    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const verified = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    if (!verified.equals(payload)) throw new HttpError(500, 'Backup integrity verification failed.');

    const date = createdAt.replace(/[:.]/g, '-');
    const pathname = 'ayat-academy-backups/' + date.slice(0, 10) + '/backup-' + date + '.enc';
    await put(pathname, file, {
      access: 'public',
      token,
      addRandomSuffix: false,
      contentType: 'application/octet-stream',
    });

    let pruned = 0;
    try {
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      let cursor: string | undefined;
      const expired: string[] = [];
      do {
        const page = await list({ prefix: 'ayat-academy-backups/', limit: 1000, cursor, token });
        for (const blob of page.blobs) {
          if (new Date(blob.uploadedAt).getTime() < cutoff) expired.push(blob.url);
        }
        cursor = page.cursor ?? undefined;
      } while (cursor);
      if (expired.length) {
        await del(expired, { token });
        pruned = expired.length;
      }
    } catch {
      console.error('Encrypted backup retention cleanup failed.');
    }

    return {
      pathname,
      pruned,
      sizeBytes: file.length,
      sha256: createHash('sha256').update(file).digest('hex'),
      collectionCount: names.length,
      documentCount: Object.values(collections).reduce((sum, docs) => sum + docs.length, 0),
    };
  } finally {
    await backupConnection.close();
  }
}

export function decryptDatabaseBackup(file: Buffer) {
  const key = getEncryptionKey();
  if (file.length < MAGIC.length + 12 + 16 || !file.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new HttpError(400, 'Backup file format is invalid.');
  }
  const iv = file.subarray(MAGIC.length, MAGIC.length + 12);
  const tag = file.subarray(MAGIC.length + 12, MAGIC.length + 28);
  const encrypted = file.subarray(MAGIC.length + 28);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  const parsed = JSON.parse(plaintext.toString('utf8')) as { format: string; createdAt: string; collections: Record<string, unknown[]> };
  if (parsed.format !== 'ayat-academy-backup-v1' || !parsed.collections) throw new HttpError(400, 'Backup contents are not recognized.');
  return {
    createdAt: parsed.createdAt,
    collections: Object.fromEntries(Object.entries(parsed.collections).map(([name, docs]) => [name, docs.map(deserializeBson)])),
  };
}
