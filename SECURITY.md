# Security policy

## Reporting a vulnerability

Do not publish exploitable details in a public issue. Use GitHub's private vulnerability reporting / Security Advisories for this repository and include reproduction steps, impact, affected routes, and any relevant request IDs. Do not include passwords, session cookies, API keys, or personal student data.

## Operational requirements before production launch

- Keep this repository private and enable GitHub two-factor authentication for every account with access.
- Protect `main`: require pull requests, require the CI workflow, dismiss stale approvals, require approval for the latest push, block force pushes and branch deletion, and restrict bypass.
- Enable secret scanning and push protection. Rotate any credential that has ever been committed.
- Keep Vercel production deployments restricted to reviewed changes on `main`; use preview deployments for testing.
- Store production credentials only in Vercel encrypted environment variables. Never put them in source code, issues, logs, or client-side variables.
- Use separate least-privilege MongoDB credentials for the application and backups. Restrict Atlas network access to fixed application egress when available. Do not remove the current application egress allowance until Vercel static egress or private connectivity is configured and tested, or production database connections may fail.
- Keep encrypted backups outside the database service and test restores regularly.
- Require administrator email verification on every sign-in, use a unique password, and secure the mailbox with MFA.
- Review Vercel, GitHub, MongoDB Atlas, Blob, and video-provider access after any suspected compromise.

## Encrypted database backups and recovery

The daily maintenance task writes AES-256-GCM encrypted database snapshots to a separate Vercel Blob store, verifies the authentication tag before upload, and prunes backups older than 30 days. Authentication sessions, device registrations, one-time verification codes, rate-limit records, and exam submission locks are intentionally excluded; a restore revokes those sessions instead of reviving them.

Keep the separate `BACKUP_ENCRYPTION_KEY` recovery file in a password manager. If the key is lost, the encrypted backups cannot be decrypted. Never commit the key or put it in a ticket or chat. To restore, download an encrypted `.enc` snapshot, set `CONFIRM_RESTORE=YES` and `RESTORE_TARGET_DB` to the exact intended database name, provide the backup key in the local environment, and run `npm run db:restore -- path-to-backup.enc`. The restore utility first creates a fresh encrypted safety backup and refuses to proceed unless the database name matches. Test recovery on a separate database before a real incident.

## Scope and limitations

Application controls reduce risk but cannot guarantee that a system is impossible to compromise. Production safety also depends on provider account security, environment variables, database network rules, backup isolation, deployment approvals, and timely dependency updates.
