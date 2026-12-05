import { readFile } from 'node:fs/promises';
import mongoose from 'mongoose';
import { createEncryptedDatabaseBackup, decryptDatabaseBackup } from '../src/lib/backup/service';

async function main() {
  const backupPath = process.argv[2];
  const uri = process.env.MONGODB_URI;
  const confirmed = process.env.CONFIRM_RESTORE === 'YES';
  const expectedDatabase = process.env.RESTORE_TARGET_DB;
  
  if (!backupPath || !uri || !confirmed || !expectedDatabase) {
    throw new Error('Usage: CONFIRM_RESTORE=YES RESTORE_TARGET_DB=expected_db MONGODB_URI=... npm run db:restore -- backup-file.enc');
  }
  
  await mongoose.connect(uri);
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error('Database connection is unavailable.');
    if (db.databaseName !== expectedDatabase) {
      throw new Error('Restore aborted: connected database name does not match RESTORE_TARGET_DB.');
    }
  
    // Preserve the current database before replacing business records.
    const safetyBackup = await createEncryptedDatabaseBackup();
    console.log('Current database safety backup stored:', safetyBackup.pathname);
  
    const decrypted = decryptDatabaseBackup(await readFile(backupPath));
    let restoredCollections = 0;
    let restoredDocuments = 0;
  
    for (const [name, documents] of Object.entries(decrypted.collections)) {
      if (!/^[A-Za-z0-9_-]+$/.test(name) || name.startsWith('system.')) {
        throw new Error('Restore aborted: backup contains an invalid collection name.');
      }
      const collection = db.collection(name);
      await collection.deleteMany({});
      for (let offset = 0; offset < documents.length; offset += 500) {
        const batch = documents.slice(offset, offset + 500) as Record<string, unknown>[];
        if (batch.length) await collection.insertMany(batch, { ordered: true });
      }
      restoredCollections++;
      restoredDocuments += documents.length;
    }
  
    // Never restore authentication sessions, device trust, or one-time challenges.
    for (const name of ['sessions', 'verificationcodes', 'ratelimits', 'trusteddevices', 'examsubmissionlocks', 'financemutationlocks']) {
      try { await db.collection(name).deleteMany({}); } catch { /* Collection may not exist yet. */ }
    }
  
    console.log('Restore completed:', { restoredCollections, restoredDocuments, authenticationSessionsRevoked: true });
  } finally {
    await mongoose.disconnect();
  }
  
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Database restore failed.');
  process.exitCode = 1;
});
