## Change summary

- 

## Required checks

- [ ] GitHub CI passes (lint, typecheck, unit tests, production build, integration tests).
- [ ] CodeQL has no new high-severity findings.
- [ ] No secrets, tokens, private student data, or payment credentials are included.
- [ ] Preview deployment tested before production.
- [ ] Student enrollment, progress, certificate, and device restrictions checked where relevant.
- [ ] Database changes are backward-compatible or include a tested migration/restore plan.
- [ ] Payment, refund, and revenue-ledger behavior has been checked if commerce changed.

## Production safety

- [ ] This change does not alter production environment variables unexpectedly.
- [ ] No direct push to `main`; merge only after required reviews and checks.
