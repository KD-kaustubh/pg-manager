import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, diffDays, formatINR, monthLabel, planReminders, todayIST } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { notify } from "@/lib/notify";

type DueInvoice = {
  id: string;
  pg_id: string;
  month: string;
  total: number;
  due_date: string;
  tenants: { profile_id: string | null } | null;
  payments: { amount: number; status: string }[];
};

const PAGE = 1000;
const SEND_BATCH = 10;

/**
 * Send rent reminders for unpaid bills. With `manual`, every unpaid bill gets one
 * (at most once a day); otherwise each bill gets the reminder for its stage, once.
 * Pass a pgId to limit it to one PG.
 */
export async function sendRentReminders(opts: { pgId?: string; manual?: boolean } = {}) {
  const admin = createAdminClient();
  const today = todayIST();

  // on the daily run, bills more than 3 days from their due date get nothing yet, so they are not fetched
  const due: DueInvoice[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = admin
      .from("invoices")
      .select("id, pg_id, month, total, due_date, tenants(profile_id), payments(amount, status)")
      .eq("status", "due")
      .order("id")
      .range(from, from + PAGE - 1);
    if (!opts.manual) query = query.lte("due_date", addDays(today, 3));
    if (opts.pgId) query = query.eq("pg_id", opts.pgId);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    due.push(...((data ?? []) as unknown as DueInvoice[]));
    if (!data || data.length < PAGE) break;
  }

  const wanted = planReminders(due, today, Boolean(opts.manual));

  // claim every reminder in one write; rows that already exist were sent before and come back empty
  const claimedIds = new Set<string>();
  for (let i = 0; i < wanted.length; i += PAGE) {
    const { data: claimed, error } = await admin
      .from("reminder_log")
      .upsert(
        wanted.slice(i, i + PAGE).map((w) => ({ invoice_id: w.inv.id, kind: w.kind })),
        { onConflict: "invoice_id,kind", ignoreDuplicates: true },
      )
      .select("invoice_id");
    if (error) throw new Error(error.message);
    for (const c of claimed ?? []) claimedIds.add(c.invoice_id);
  }
  const toSend = wanted.filter((w) => claimedIds.has(w.inv.id));

  let sent = 0;
  for (let i = 0; i < toSend.length; i += SEND_BATCH) {
    const counts = await Promise.all(toSend.slice(i, i + SEND_BATCH).map(({ inv }) => remind(inv, today)));
    sent += counts.reduce((a, b) => a + b, 0);
  }
  return { sent, skipped: due.length - toSend.length };
}

function remind(inv: DueInvoice, today: string) {
  const paid = inv.payments.filter((p) => p.status === "captured").reduce((s, p) => s + Number(p.amount), 0);
  const amount = formatINR(Number(inv.total) - paid);
  const month = monthLabel(inv.month);
  const daysLeft = diffDays(today, inv.due_date);
  const title =
    daysLeft > 0
      ? `Rent due in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`
      : daysLeft === 0
        ? "Rent is due today"
        : `Rent is ${-daysLeft} day${daysLeft === -1 ? "" : "s"} overdue`;
  const body =
    daysLeft >= 0
      ? `Your ${month} bill of ${amount} is due on ${formatDate(inv.due_date)}. You can pay it in the app.`
      : `Your ${month} bill of ${amount} was due on ${formatDate(inv.due_date)}. Please pay it as soon as you can.`;
  return notify(inv.pg_id, [inv.tenants!.profile_id!], { kind: "rent", title, body, link: "/tenant/rent" });
}
