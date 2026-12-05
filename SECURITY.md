# Security policy

## Reporting a vulnerability

Do not publish exploitable details in a public issue. Use GitHub's private vulnerability reporting / Security Advisories for this repository and include reproduction steps, impact, affected routes, and any relevant request IDs. Do not include passwords, session cookies, API keys, or personal student data.

## Operational requirements before production launch

- Keep this repository private and enable GitHub two-factor authentication for every account with access.
- Protect `main`: require pull requests, require the CI workflow, dismiss stale approvals, require approval for the latest push, block force pushes and branch deletion, and restrict bypass.
- Enable secret scanning and push protection. Rotate any credential that has ever been committed.
- Keep Vercel production deployments restricted to reviewed changes on `main`; use preview deployments for testing.
- Store production credentials only in Vercel encrypted environment variables. Never put them in source code, issues, logs, or client-side variables.
- Use separate least-privilege MongoDB credentials for the application and backups. Restrict Atlas network access; do not use `0.0.0.0/0` unless there is a documented temporary reason.
- Keep encrypted off-platform backups and test restores regularly.
- Require administrator email verification on every sign-in, use a unique password, and secure the mailbox with MFA.
- Review Vercel, GitHub, MongoDB Atlas, Blob, and video-provider access after any suspected compromise.

## Scope and limitations

Application controls reduce risk but cannot guarantee that a system is impossible to compromise. Production safety also depends on provider account security, environment variables, database network rules, backup isolation, deployment approvals, and timely dependency updates.
