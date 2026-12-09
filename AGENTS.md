# Ayat Academy — Project Instructions

Central standards:
- https://github.com/MarwanTargetWise/targetwise-company-standards./blob/main/AGENTS.md
- https://github.com/MarwanTargetWise/targetwise-company-standards./blob/main/engineering/ENGINEERING-STANDARD.md

Read and follow the central TargetWise standards together with this project's SECURITY.md, README.md, phase status documents, and existing code. Project-specific controls may be stricter; never weaken them silently.

## Verified project context
- Repository: `SKINEBYAYAT/ayat-academy`
- Active working branch for this standards integration: `security-hardening-product-completion`
- Product: Ayat Academy, a skincare academy platform.
- Current documented scope is Phase 1: accounts, authentication, roles, profile management, database schemas, and responsive account pages. Do not assume later course/exam phases are implemented.
- Stack from package.json: Next.js 16.5.0, React 19.3.0, TypeScript 6, MongoDB via Mongoose 9, Zod 4, bcryptjs, Nodemailer, Vercel Blob, Tailwind CSS 4; Node 22.x.
- Existing scripts include lint, typecheck, unit tests, integration tests, admin creation, and database restore. Inspect their implementation before invoking operational scripts.

## Security is strict
- Treat SECURITY.md as mandatory. Preserve its production security requirements and backup/recovery procedures.
- Protect student, parent, administrator, account, profile, authentication, verification, and any future learning records as sensitive data.
- Enforce authorization and role checks on the server for every protected operation.
- Validate all inputs with schemas at trust boundaries; avoid trusting client-provided roles, IDs, email verification state, or ownership.
- Keep MongoDB URI, AUTH_SECRET, email credentials, Blob tokens, backup encryption keys, OAuth secrets, and all other credentials server-only.
- Never expose secrets in browser bundles, logs, commits, issues, screenshots, or chat.
- Never create authentication bypasses, fake accounts, hardcoded OTPs, or insecure shortcuts for development.
- Preserve email verification and account lifecycle protections; incomplete verification must not grant authenticated access.
- Apply rate limits and abuse controls to login, signup, verification, password reset, and administrative actions.
- Use secure cookies and session handling. Revoke sessions appropriately on security-sensitive account changes and restores.
- Keep backups encrypted and separate from the live database. Never disclose or commit recovery keys.
- Do not run database restore, destructive migrations, production data edits, or credential rotations without explicit approval and a verified recovery plan.
- High/critical unresolved vulnerabilities block production unless Marwan explicitly approves a documented exception.

## Privacy and data boundaries
- Collect only data required for academy operations.
- Prevent one student's or parent's account from accessing another's records.
- Do not expose private student data in public pages, metadata, error messages, or analytics.
- Document retention, export, correction, and deletion requirements as the platform evolves.
- Use synthetic/test data in development and tests.

## Design and product quality
- Keep the experience polished, calm, trustworthy, accessible, and aligned with Ayat Academy's brand.
- Prioritize responsive layouts, readable typography, clear navigation, accessible forms, and understandable validation/error states.
- Keep the account experience consistent across registration, login, verification, profile, and admin workflows.
- Do not implement out-of-scope phases without explicit product approval. Update phase documentation when scope is approved and implemented.

## Workflow and release
- Preserve the existing phase-based development process and status documents.
- Work on isolated branches. Do not merge or deploy to production without Marwan's explicit approval.
- Run the relevant lint, typecheck, unit tests, integration tests, and build for the change; report actual results.
- Test authorization, account verification, role boundaries, rate limiting, and failure paths where relevant.
- Use Preview for verification. Production deployment must remain restricted to reviewed and approved changes on main, consistent with SECURITY.md.
- Do not change production database egress/network rules without first validating the replacement path, as documented in SECURITY.md.

## Completion report
Report changed files, security implications, tests actually run, Preview/deployment status, remaining risks, and required approvals. Never claim a test or deployment succeeded unless verified.
