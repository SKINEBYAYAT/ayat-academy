# Private course-resource storage

Course resources are protected learning materials. New resource uploads must use a dedicated Vercel Blob **Private** store; public course imagery continues to use the existing public store.

## Required Vercel configuration

1. In the Ayat Academy Vercel project, create a second Blob store and select **Private** access.
2. Connect it to the correct Vercel project and deployment environments.
3. Set its read-write token as the server-only environment variable `PRIVATE_BLOB_READ_WRITE_TOKEN`.
4. Keep the existing public image-store token in `BLOB_READ_WRITE_TOKEN`.
5. Redeploy the Preview environment and test an uploaded resource as an enrolled student and as a non-enrolled account.

Never use a `NEXT_PUBLIC_*` variable for either token. The application now fails closed when a resource upload or private download is attempted without the private-store token.

## Existing resources: migration is required

Changing the upload code does **not** convert previously uploaded public blobs into private objects. Any old resource URL from a public store remains accessible until that old object is deleted.

After configuring both tokens locally in `.env.local`:

1. Run a dry run:
   `npm run media:migrate-public-resources`
2. Review the number of public resource references it found. The dry run only counts references; the apply run validates each downloaded file's content type and size and reports failures.
3. Back up the MongoDB database and verify the backup can be restored to a separate test database.
4. Run the migration against the intended database only after approval:
   `npm run media:migrate-public-resources -- --apply`
5. Verify each migrated lesson resource through the authenticated course-resource route, and verify that its former public URL no longer works after allowing up to 60 seconds for CDN deletion to propagate.
6. Review the migration summary. If old public blob deletion failed, the script reports the lesson and resource index so the old object can be removed manually.

The script updates each lesson resource only if its stored reference still matches the value read before migration. If that compare-and-set fails, it deletes the newly uploaded private copy rather than overwriting a concurrent edit.

Do not run the apply mode against production until the database backup and recovery path have been verified and Marwan has approved the migration.
