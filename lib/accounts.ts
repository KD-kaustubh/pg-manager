import "server-only";
import { createClient } from "@/lib/supabase/server";
import { invoiceState, type InvoiceState } from "@/lib/billing";

export type LedgerRow = {
  invoiceId: string;
  tenantName: string;
  room: string | null;
  rent: number;
  electricity: number;
  total: number;
  dueDate: string;
  state: InvoiceState;
  paidAt: string | null;
  paymentId: string | null;
  /** received so far, online, in cash or by UPI (can be part of the total) */
  received: number;
};

type InvoiceQ = {
  id: string;
  rent_amount: number;
  electricity_amount: number;
  total: number;
  due_date: string;
  status: string;
  paid_at: string | null;
  tenants: { full_name: string; rooms: { number: string } | null } | null;
  payments: { razorpay_payment_id: string | null; status: string; amount: number }[];
};

export async function getLedger(month: string) {
  const supabase = await createClient();
  const [{ data: inv }, { data: tenants }] = await Promise.all([
    supabase
      .from("invoices")
      .select(
        "id, rent_amount, electricity_amount, total, due_date, status, paid_at, tenants(full_name, rooms(number)), payments(razorpay_payment_id, status, amount)",
      )
      .eq("month", month),
    supabase.from("tenants").select("deposit_amount, deposit_status").eq("status", "active"),
  ]);

  const rows: LedgerRow[] = ((inv ?? []) as unknown as InvoiceQ[])
    .map((i) => {
      return {
        invoiceId: i.id,
        tenantName: i.tenants?.full_name ?? "Former tenant",
        room: i.tenants?.rooms?.number ?? null,
        rent: Number(i.rent_amount),
        electricity: Number(i.electricity_amount),
        total: Number(i.total),
        dueDate: i.due_date,
        state: invoiceState(i),
        paidAt: i.paid_at,
        paymentId: i.payments.find((p) => p.status === "captured")?.razorpay_payment_id ?? null,
        received: Math.min(
          Number(i.total),
          i.payments.filter((p) => p.status === "captured").reduce((s, p) => s + Number(p.amount), 0),
        ),
      };
    })
    .sort((a, b) => (a.room ?? "zzz").localeCompare(b.room ?? "zzz") || a.tenantName.localeCompare(b.tenantName));

  const sum = (xs: LedgerRow[]) => xs.reduce((s, r) => s + r.total, 0);
  const left = (xs: LedgerRow[]) => xs.reduce((s, r) => s + r.total - r.received, 0);
  const paid = rows.filter((r) => r.state === "paid");
  const overdue = rows.filter((r) => r.state === "overdue");
  const due = rows.filter((r) => r.state === "due");
  const deposits = (tenants ?? []) as { deposit_amount: number; deposit_status: string }[];

  return {
    rows,
    totals: {
      billed: sum(rows),
      collected: rows.reduce((s, r) => s + (r.state === "paid" ? r.total : r.received), 0),
      pending: left(due) + left(overdue),
      overdue: left(overdue),
      overdueCount: overdue.length,
      paidCount: paid.length,
      rent: rows.reduce((s, r) => s + r.rent, 0),
      electricity: rows.reduce((s, r) => s + r.electricity, 0),
      depositsHeld: deposits.filter((d) => d.deposit_status === "held").reduce((s, d) => s + Number(d.deposit_amount), 0),
      depositsPending: deposits.filter((d) => d.deposit_status === "pending").reduce((s, d) => s + Number(d.deposit_amount), 0),
      depositsPendingCount: deposits.filter((d) => d.deposit_status === "pending").length,
    },
  };
}
