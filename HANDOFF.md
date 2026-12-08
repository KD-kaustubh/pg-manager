# Handoff: PG Manager (2026-12-08)

## Goal

Prepare PG Manager for the Neuralix.ai "Software Engineer – AI Products" interview: add electricity usage alerts and an "Ask your PG" assistant, add CI/CD and Docker, and put the app live on free hosting.

## State

- Live: https://pg-manager-pi.vercel.app (Vercel project `pg-manager`, team `kaustubh-3997`). Demo logins are shown on the login page (`SHOW_DEMO_LOGINS=true`).
- Database: Supabase project `pg-manager`, ref `jmlbiizoicezujahmcmz`, region `ap-south-1` (Mumbai), org "PG Manager". All migrations and the demo seed are applied.
- Database password: `~/.pg-manager/db-password` (never committed). Razorpay webhook secret: `~/.pg-manager/razorpay-webhook-secret`.
- Checks on the final code:
  - `npx tsc --noEmit` and `npx eslint .`: clean
  - `npm test`: 58 unit tests
  - `npx supabase test db`: 78 database tests (run on a freshly reset database)
  - `npx playwright test`: 12 browser tests (`E2E_AI=1` adds the real assistant call)
  - GitHub Actions: app, database, browser and Docker jobs all green
- Live checks done: logins for every role, manager screens, the assistant answering "Which beds are free?", and a Razorpay test payment (`pay_U9Yxeud7ziadJi`, captured, bill marked paid).

## What changed

- **Usage alerts:** `lib/anomaly.ts` scores each room's units per occupant-day against its last six months (robust z-score with median and MAD). `lib/usage.ts` writes alerts after each reading and notifies staff; `/manager/usage` shows charts and Real problem / Expected review buttons. Months confirmed as real problems are left out of later baselines.
- **Ask your PG:** `lib/assistant-core.ts` runs a provider-neutral tool-calling loop (5-round cap, fallback to the next model). `lib/assistant.ts` defines six read-only tools that query through the signed-in user's Supabase client, so row-level security applies. Models: `gpt-5-mini`, then `gpt-4.1-mini`, through AI Pipe. A database function limits each person to 30 questions a day.
- **CI/CD:** `.github/workflows/ci.yml` (types, lint, unit, build; pgTAP in a local Supabase; Playwright; Docker build). `deploy-db.yml` runs `supabase db push --remote` after CI passes on `master`.
- **Docker:** multi-stage `Dockerfile`, Node 22 alpine, non-root user, Next standalone output (enabled by `STANDALONE=1`, which only the Dockerfile sets).
- **Schedule:** `vercel.json` runs rent reminders daily at 9:00 IST.

## Watch out for

- The live site is a public demo with made-up data and a known password. Anyone can sign in and change it. For a real PG, create a new Supabase project and push migrations **without** `--include-seed`.
- To reset the demo data: `npx supabase db reset --remote` (wipes the hosted database, then reapplies migrations and the seed).
- The Supabase CLI targets the local database unless `--remote` is passed.
- pgTAP tests expect a fresh seed; run `npx supabase db reset` after the browser tests.
- `vercel link` appends `.env*` to `.gitignore`, which hides `.env.example`; remove that line if it comes back.
- Vercel's free plan has no fixed outbound IP, so Razorpay API keys must stay without an IP allowlist.

## Next steps

1. Check Razorpay → Webhooks → recent deliveries shows 200 for `payment.captured` and `order.paid`.
2. Optional: SMTP settings in Vercel for real reminder emails.
3. Upload real PG photos in Settings so the public page and its share preview show them.
