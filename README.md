# PG Manager

A web app for PGs and hostels in India: rent, shared electricity, food menu, complaints, move-outs with fair deposit refunds, expenses and profit, and a public page that fills empty beds. One login; each person sees the screens for their role.

**Live demo:** https://pg-manager-pi.vercel.app (made-up data; payments run in Razorpay test mode). Sign in with `owner@pg.test`, `manager@pg.test` or `tenant2@pg.test`, password `password123`. To pay a bill, choose Netbanking and press Success on Razorpay's test bank page; no real money moves.

| Role | Screens |
|---|---|
| Tenant | **Rent** (pay online) · **Electricity** (room reading, your share, meter photo) · **Complaints** · **Menu** · **Notices** · **Move out** (give notice, see your refund) |
| Manager | **Readings** (one per room, split by days stayed, read from a photo) · **Usage** (electricity per room, alerts when a room uses far more than its own history) · **Ask** (plain-English questions answered from the PG's own data) · **Tenants** (add, record notice, check out, settle deposit) · **Complaints** · **Bookings** (leads from the public page) · **Expenses** · **Menu** · **Notices** |
| Owner | **Accounts** (collected, overdue, profit, 6-month chart, reminders, CSV) · **Vacancies** (live, incl. beds about to free up) · **Rooms** · **Settings** (deposit rules, price list, public page) · plus every manager screen |
| Visitor (no login) | **Public page** `/p/<name>`: prices, free beds, menu, house rules, book a visit or pay a token to hold a bed |

Stack: Next.js 15 (App Router, server actions) · Tailwind v4 · Supabase (Postgres + row level security, Auth, Storage, Realtime) · Razorpay · AI Pipe (meter photos, the Ask assistant) · GitHub Actions · Docker.

## House rules built in

These are the defaults; the owner can change them in **Settings**.

- **Food is included** in every room. Rooms are AC or non-AC, 1 to 5 sharing.
- **Price list** (per person per month, typical Chennai rates for 2026):

  | Sharing | Non-AC | AC |
  |---|---|---|
  | Single | ₹13,000 | ₹16,500 |
  | 2 | ₹9,000 | ₹11,000 |
  | 3 | ₹7,800 | ₹9,500 |
  | 4 | ₹7,000 | ₹8,500 |
  | 5 | ₹6,200 | ₹7,500 |

- **Deposit ₹5,000**, of which **₹1,000 is maintenance and never refunded**.
- **30 days' notice.** On leaving, the refund is ₹4,000 minus the final electricity bill, anything unpaid and any other deductions. With less notice, rent for the missing days (monthly rent ÷ 30 per day) is also taken off. If deductions are more than the deposit, the screen shows what the tenant owes.
- **First and last month are charged by days stayed**, and the room's electricity is split by the days each person stayed.
- **Token advance ₹1,000** from the public page holds a bed until 2 days after the planned move-in and comes off the deposit.

## Run it locally

Needs Node 20+ and Docker Desktop (for local Supabase).

```bash
npm install
npx supabase start          # first run downloads the images; applies migrations + demo data
cp .env.example .env.local  # paste the anon + service role keys `supabase start` printed
npm run dev                 # http://localhost:3000
```

Demo logins (password `password123`): `owner@pg.test`, `manager@pg.test`, `tenant1@pg.test` … `tenant10@pg.test`.
The login page has one-click buttons for these in development. The public page is at http://localhost:3000/p/sunrise-pg-velachery.

The demo data is set around 10 November 2026 and includes someone who has given notice (tenant 9), someone who has left and is waiting for their refund (tenant 10), expenses, notices and bookings. `npx supabase db reset` restores it at any time.

**Emails** go to Supabase's local mail catcher: open http://127.0.0.1:54324 to read them.

### Optional keys

| Feature | Settings in `.env.local` |
|---|---|
| Online rent payments and token advances | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (test mode keys), and `RAZORPAY_WEBHOOK_SECRET` for the webhook |
| Reading meters from photos, and the Ask assistant | `AI_PIPE` (an [AI Pipe](https://aipipe.org) token). Meter photos try Gemini, then OpenAI (and Claude first if `ANTHROPIC_API_KEY` is set); if all fail, the photo is kept and the manager types the number. The assistant uses OpenAI models through AI Pipe, read-only tools that respect row level security, and a limit of 30 questions per person per day. |
| Real emails in production | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (any SMTP service, e.g. Resend) |
| Daily rent reminders | `CRON_SECRET`, then call `POST /api/cron/reminders` once a day with `Authorization: Bearer <CRON_SECRET>` (Vercel Cron, Supabase pg_cron, GitHub Actions…) |

Razorpay test payments: UPI `success@razorpay` or a [test card](https://razorpay.com/docs/payments/payments/test-card-details/). Webhook: `https://<your-domain>/api/webhooks/razorpay`, events `payment.captured` and `order.paid`.

## How the money works

![How the money moves: monthly bills and payments, then notice, check-out, settlement and refund](docs/money-flow.svg)

- **Bills**: the manager clicks *Create rent bills* on Readings. One bill per tenant who stayed at least a day that month, due on the PG's due day. Running it again only adds missing bills.
- **Electricity**: `split_electricity()` charges *(current − previous) × rate* for the room and splits it, in paise, by the days each person stayed that month (including someone who left mid-month). A reading entered after someone has already paid that month rolls on to their next bill.
- **Payments**: tenants pay online through Razorpay, or a manager or the owner records cash or UPI on the Tenants screen (part payments are fine). A bill turns paid only when the payments add up to its total; the owner is told about every payment and every deposit received.
- **Move-out**: tenant gives notice (or the manager records it); this only records the last day, bills stay as they are → manager checks them out (bed freed, the last bill is cut to the days stayed or created if missing, and that month's electricity is re-split) → once the final reading is in, the settlement is finalised (what is still owed is paid from the deposit, and rent already paid for days after leaving is given back) → manager marks the refund as paid with a UPI reference. The tenant can sign in after leaving to follow it.
- **Profit**: money in (rent and electricity received, maintenance charges, deposit deductions, less rent given back at settlement) minus expenses. The *electricity check* compares the board bill you paid with what tenants were charged.

## Security

- Row level security on every table: tenants see only their own bills, readings (for the months they stayed), charges, complaints, settlement and notifications. Staff see only their own PG. Expenses and bookings are staff-only.
- Visitors on the public page can only call `public_listing()`, which returns prices and bed counts, never names, phones or bills. Visit requests are limited per phone, per visitor and per PG each day, and have a hidden spam trap.
- Only the server (service role) marks bills paid, holds beds or writes notifications. Moving money (check-out, payments in cash or UPI, settlement) goes through database functions that check the caller is staff of that PG.
- Signed-in users can write only the columns the app needs (for example staff may mark a deposit received, a complaint resolved or a refund paid). Nobody can delete tenants or meter readings through the API, rooms and beds are owner-only, and links between records must stay inside one PG.
- Tenant documents, meter photos and expense receipts are private and opened through 5-minute links. Listing photos are public by design.

## Project layout

```
app/login                       sign in
app/p/[slug]                    public listing + booking (no login)
app/(app)/tenant/*              rent, electricity, complaints, move-out
app/(app)/manager/*             meter-readings, tenants (+ new, [id]/checkout), complaints, bookings, expenses
app/(app)/owner/*               accounts (+ CSV), vacancies, rooms, settings
app/(app)/menu, notices, notifications, more
app/api/payments/*              Razorpay order + verify (rent)
app/api/bookings/verify         token payment verify (public)
app/api/webhooks/razorpay       Razorpay webhook
app/api/cron/reminders          daily rent reminders
lib/billing.ts, lib/settlement.ts   pure money and date rules (unit-tested)
lib/notify.ts                   in-app + email notifications (add WhatsApp as another channel here)
lib/meter-vision.ts             reads a meter photo with Claude
supabase/migrations             schema, row level security, billing and move-out functions
supabase/seed.sql               demo PG in Velachery, Chennai
```

## Electricity usage alerts

Each new meter reading is compared with the same room's last six months, per occupant-day (units ÷ days people stayed), so a room that gains a tenant is not flagged. The score is a robust z-score (distance from the median in units of the median absolute deviation), so one odd month cannot drag the baseline. A month is flagged at a score of 3.5 or more and at least 30 units above expected. Staff mark each alert **Real problem** or **Expected**; confirmed problems are left out of later baselines. Scoring: `lib/anomaly.ts` (unit-tested); alerts: `lib/usage.ts`.

## Tests and CI

```bash
npm test                 # unit tests: billing, settlement, anomaly scoring, assistant loop (vitest)
npx supabase test db     # database rules: permissions, cross-PG links, billing, alerts, quotas (pgTAP)
npm run build && npx playwright test   # browser tests against the local stack (resets the database first)
E2E_AI=1 npx playwright test e2e/assistant.spec.ts   # the assistant, against the real AI service
```

GitHub Actions (`.github/workflows/ci.yml`) runs types, lint, unit tests and the build; the database tests in a local Supabase; the browser tests; and a Docker build, on every push. After CI passes on `master`, `deploy-db.yml` applies new migrations to the hosted project (it needs the `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_REF` repository secrets).

## Docker

```bash
docker build -t pg-manager --build-arg NEXT_PUBLIC_SUPABASE_URL=... --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=... .
docker run -p 3000:3000 --env-file .env.production pg-manager
```

The image holds only the standalone server (Node 22, non-root user), so it can run on any server with Docker, including networks without internet access once the image is copied in.

## Deploying

The live demo runs on Vercel (app) and Supabase (database, Mumbai region), both on free plans.

- **App:** Vercel builds every push to `master`; pull requests get preview links.
- **Database:** after CI passes on `master`, `deploy-db.yml` applies new migrations to the hosted project.
- **Daily reminders:** `vercel.json` calls `/api/cron/reminders` at 9:00 IST with `CRON_SECRET`.
- **Payments:** the Razorpay test webhook points at `/api/webhooks/razorpay`.

## Using a hosted Supabase project

Create a project at supabase.com, run `npx supabase link --project-ref <ref>` and `npx supabase db push`, and put the project URL, anon key and service role key in your env. Create the first owner by signing up a user in the dashboard and inserting a `pgs` row and a `profiles` row (`role = 'owner'`) for them. Everything else (prices, rooms, tenants) is done in the app.
