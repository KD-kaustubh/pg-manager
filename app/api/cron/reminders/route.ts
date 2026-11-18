import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { sendRentReminders } from "@/lib/reminders";

// Call this once a day from a scheduler (Vercel Cron, Supabase pg_cron + pg_net, GitHub Actions…):
//   curl -X POST https://<your-domain>/api/cron/reminders -H "Authorization: Bearer $CRON_SECRET"
// Each bill gets each reminder stage only once, so calling it more often is harmless.
async function handle(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  // compare bytes, not characters: a non-ASCII header of the same length would make timingSafeEqual throw
  const a = Buffer.from(given);
  const b = Buffer.from(secret ?? "");
  const ok = Boolean(secret) && a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) return NextResponse.json({ error: "Not allowed" }, { status: 401 });

  const result = await sendRentReminders();
  return NextResponse.json(result);
}

export const POST = handle;
export const GET = handle; // Vercel Cron sends GET
