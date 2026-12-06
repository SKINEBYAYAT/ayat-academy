import test from 'node:test';
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { decryptDatabaseBackup } from '../src/lib/backup/service';

test('encrypted database backups authenticate and restore BSON identifiers and dates', () => {
  const key = Buffer.alloc(32, 7);
  process.env.BACKUP_ENCRYPTION_KEY = key.toString('hex');
  const payload = Buffer.from(JSON.stringify({
    format: 'ayat-academy-backup-v1',
    createdAt: '2026-12-05T00:00:00.000Z',
    collections: {
      users: [{ _id: { $oid: '507f1f77bcf86cd799439011' }, createdAt: { $date: '2026-12-04T12:00:00.000Z' } }],
    },
  }));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const file = Buffer.concat([Buffer.from('AYATBKP1'), iv, cipher.getAuthTag(), encrypted]);

  const restored = decryptDatabaseBackup(file);
  const user = restored.collections.users[0] as { _id: mongoose.Types.ObjectId; createdAt: Date };
  assert.equal(user._id.toHexString(), '507f1f77bcf86cd799439011');
  assert.ok(user.createdAt instanceof Date);
  assert.equal(user.createdAt.toISOString(), '2026-12-04T12:00:00.000Z');

  const tampered = Buffer.from(file);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decryptDatabaseBackup(tampered));
});
