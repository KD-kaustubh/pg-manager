# PG Manager

A web app for PGs and hostels in India: rent, shared electricity, food menu, complaints, move-outs with fair deposit refunds, expenses and profit, and a public page that fills empty beds. One login; each person sees the screens for their role.

| Role | Screens |
|---|---|
| Tenant | **Rent** (pay online) · **Electricity** (room reading, your share, meter photo) · **Complaints** · **Menu** · **Notices** · **Move out** (give notice, see your refund) |
| Manager | **Readings** (one per room, split by days stayed, read from a photo) · **Tenants** (add, record notice, check out, settle deposit) · **Complaints** · **Bookings** (leads from the public page) · **Expenses** · **Menu** · **Notices** |
| Owner | **Accounts** (collected, overdue, profit, 6-month chart, reminders, CSV) · **Vacancies** (live, incl. beds about to free up) · **Rooms** · **Settings** (deposit rules, price list, public page) · plus every manager screen |
| Visitor (no login) | **Public page** `/p/<name>`: prices, free beds, menu, house rules, book a visit or pay a token to hold a bed |

Stack: Next.js 15 (App Router, server actions) · Tailwind v4 · Supabase (Postgres + row level security, Auth, Storage, Realtime) · Razorpay · Claude (meter photos).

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
| Reading meters from photos | `ANTHROPIC_API_KEY` (Claude, tried first) and/or `AI_PIPE` (an [AI Pipe](https://aipipe.org) token, used as a backup through Gemini, then OpenAI). If one service fails it moves to the next; if all fail, the photo is still kept as proof and the manager types the number. |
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

## Tests

```bash
npm test        # billing, day-based splits and deposit settlement rules (vitest)
npx supabase test db   # database rules: permissions, cross-PG links, notice, check-out, payments (pgTAP)
npm run lint
npm run build
```

## Using a hosted Supabase project

Create a project at supabase.com, run `npx supabase link --project-ref <ref>` and `npx supabase db push`, and put the project URL, anon key and service role key in your env. Create the first owner by signing up a user in the dashboard and inserting a `pgs` row and a `profiles` row (`role = 'owner'`) for them. Everything else (prices, rooms, tenants) is done in the app.
