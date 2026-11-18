# Handoff: PG Manager (2026-11-18)

## Goal

Audit PG Manager with the installed skills, fix what the audits found, close the gaps left afterwards, and prepare a LinkedIn launch (video and post, kept outside git in `linkedin/`).

## State

- Commits: `8a9aa6b` (baseline), `cc6654c` (audit fixes, cash payments, money-flow diagram), then the gap fixes.
- Checks on the final code:
  - `npx tsc --noEmit` and `npx eslint .`: clean
  - `npm test`: 44 unit tests
  - `npx supabase test db`: 60 database tests
  - browser checks: 74 core, 7 payments and deposits, 11 signed webhooks and bed holds
  - `npm run build`: passes
- Security audit report: `~/security-audit-skill/PG/run-1/` (quick, source-only pass; six leads, all fixed).

## What changed

### Audit fixes (`cc6654c`)

- Notice only records the last day; check-out cuts the final bill to the days stayed and re-splits that month's electricity.
- Managers and the owner record cash or UPI (part payments allowed) and mark deposits received; the owner is notified.
- Database permissions: column-level writes, no deletes of tenants or meter readings, owner-only rooms and beds, links kept inside one PG, storage paths kept inside the PG's folder.
- Public form limits per phone, visitor and PG; reminders built for scale; India-time dates; money-flow diagram in `docs/`.

### Gap fixes (`supabase/migrations/20261118000000_close_gaps.sql`)

- `hold_bed()` holds a bed for a paid token in one locked step, so two payments never get the same bed.
- Vacancies shows beds held by a token as held, not free.
- People who have left no longer read the menu, notices or beds; tenants read only their own bed (this also limits Realtime).
- `finalise_settlement()` recalculates every figure from the bills and stores the database's own numbers.
- Every policy calls its helper functions once per query instead of once per row.
- Reminder planning is a pure function with tests; signed webhooks are tested end to end with a test-only secret.

## Still open

- Runtime confirmation of the six original audit leads needs a machine with a sandbox; the fixes are covered by the database tests.
- The app has not been deployed. See "Next steps".

## Watch out for

- Running `npm run build` while `next dev` runs breaks the dev server (shared `.next` folder). Stop dev first.
- The seed's demo password `password123` must never reach a hosted project.
- Apply migrations to any hosted database with `npx supabase db push`.

## Next steps

1. Create a hosted Supabase project and run `npx supabase db push`.
2. Deploy (for example Vercel) with the Razorpay keys and webhook secret, `CRON_SECRET`, SMTP settings and `NEXT_PUBLIC_SITE_URL`.
3. Point the Razorpay webhook at `/api/webhooks/razorpay` and schedule a daily call to `/api/cron/reminders`.
4. Upload real PG photos in Settings so the public page and its share preview show them.
