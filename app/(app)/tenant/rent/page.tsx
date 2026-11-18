import Link from "next/link";
import { CheckCircle2, ChevronRight, ReceiptIndianRupee } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMyTenant } from "@/lib/tenant";
import { daysInMonth, formatINR, formatRupees, monthLabel, stayDays } from "@/lib/billing";
import { roomTypeLabel } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, Notice, PageHeader } from "@/components/ui";
import { PayButton } from "@/components/pay-button";
import { InvoiceBadge } from "@/components/invoice-badge";
import { NumberTicker } from "@/components/magicui/number-ticker";

type Invoice = {
  id: string;
  month: string;
  rent_amount: number;
  electricity_amount: number;
  total: number;
  due_date: string;
  status: "due" | "paid";
  paid_at: string | null;
  payments: { razorpay_payment_id: string | null; status: string; method: string; amount: number }[];
};

export default async function RentPage() {
  const session = await requireRole("tenant");
  const tenant = await getMyTenant(session.userId);
  const supabase = await createClient();
  const { data } = await supabase
    .from("invoices")
    .select("id, month, rent_amount, electricity_amount, total, due_date, status, paid_at, payments(razorpay_payment_id, status, method, amount)")
    .order("month", { ascending: false });
  const invoices = (data ?? []) as Invoice[];

  const unpaid = invoices.filter((i) => i.status === "due").sort((a, b) => a.month.localeCompare(b.month));
  const current = unpaid[0] ?? invoices[0];
  const received = (i: Invoice) => i.payments.filter((p) => p.status === "captured").reduce((s, p) => s + Number(p.amount), 0);
  const outstanding = unpaid.reduce((s, i) => s + Number(i.total) - received(i), 0);
  // bills are cut to the days stayed only at check-out, so a planned last day does not change them
  const end = tenant?.move_out ?? null;

  /** "6 of 30 days" when a bill covers only part of the month. */
  const partMonth = (month: string) => {
    if (!tenant) return null;
    const days = stayDays(month, tenant.move_in, end);
    const dim = daysInMonth(month);
    return days < dim ? `${days} of ${dim} days` : null;
  };

  return (
    <>
      <PageHeader
        title="Rent"
        description={
          tenant?.room
            ? `Room ${tenant.room.number}${tenant.bed ? `, bed ${tenant.bed.label}` : ""} · ${roomTypeLabel(tenant.room.sharing, tenant.room.ac)} · ${formatRupees(tenant.monthly_rent)} a month`
            : undefined
        }
        action={<Badge tone="success">Food included</Badge>}
      />

      {tenant?.status === "left" ? (
        <Link href="/tenant/move-out" className="mb-4 block">
          <Notice tone="primary">
            <span className="flex items-center justify-between gap-2">
              You moved out on {formatDate(tenant.move_out)}. See your deposit refund
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </span>
          </Notice>
        </Link>
      ) : tenant?.last_day ? (
        <Link href="/tenant/move-out" className="mb-4 block">
          <Notice tone="warning">
            <span className="flex items-center justify-between gap-2">
              You&apos;re moving out on {formatDate(tenant.last_day)}. See your deposit refund
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </span>
          </Notice>
        </Link>
      ) : null}

      {!current ? (
        <Card>
          <EmptyState icon={<ReceiptIndianRupee className="size-6" />} title="No rent bills yet">
            Your manager hasn&apos;t created this month&apos;s bill yet. It will show up here.
          </EmptyState>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 p-5">
            <div>
              <div className="text-sm text-muted">{monthLabel(current.month)}</div>
              <div className="font-display tabular mt-1 text-4xl font-bold tracking-tight">
                <NumberTicker value={Number(current.total)} prefix="₹" decimalPlaces={2} />
              </div>
              <div className="mt-1 text-sm text-muted">
                {current.status === "paid" ? `Paid on ${formatDate(current.paid_at)}` : `Due by ${formatDate(current.due_date)}`}
              </div>
            </div>
            <InvoiceBadge invoice={current} />
          </div>
          <dl className="grid grid-cols-2 border-t border-border text-sm">
            <div className="border-r border-border p-4">
              <dt className="text-xs text-muted">Rent{partMonth(current.month) ? ` (${partMonth(current.month)})` : ""}</dt>
              <dd className="tabular mt-0.5 font-medium">{formatINR(current.rent_amount)}</dd>
            </div>
            <div className="p-4">
              <dt className="text-xs text-muted">Electricity</dt>
              <dd className="tabular mt-0.5 font-medium">{formatINR(current.electricity_amount)}</dd>
            </div>
          </dl>
          <div className="border-t border-border bg-surface-2/50 p-5">
            {current.status === "paid" ? (
              <p className="flex items-center gap-2 text-sm text-success">
                <CheckCircle2 className="size-4" aria-hidden /> All paid for {monthLabel(current.month)}.
              </p>
            ) : (
              <>
                {unpaid.length > 1 && (
                  <p className="mb-3 text-sm text-danger">
                    You have {unpaid.length} unpaid bills ({formatINR(outstanding)} in total). Pay the oldest first.
                  </p>
                )}
                {received(current) > 0 && (
                  <p className="mb-3 text-sm text-muted">
                    {formatINR(received(current))} received so far. {formatINR(Number(current.total) - received(current))} left to pay.
                  </p>
                )}
                <PayButton invoiceId={current.id} label={`Rent for ${monthLabel(current.month)}`} />
                <p className="mt-3 text-xs text-muted">UPI, cards and net banking through Razorpay.</p>
              </>
            )}
          </div>
        </Card>
      )}

      {invoices.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="History" />
          <ul className="divide-y divide-border">
            {invoices.map((inv) => {
              const pay = inv.payments.find((p) => p.status === "captured");
              const part = partMonth(inv.month);
              return (
                <li key={inv.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{monthLabel(inv.month)}</div>
                    <div className="truncate text-xs text-muted">
                      Rent {formatINR(inv.rent_amount)}
                      {part ? ` (${part})` : ""} + electricity {formatINR(inv.electricity_amount)}
                      {pay?.method === "deposit" ? " · taken from deposit" : pay?.razorpay_payment_id ? ` · ${pay.razorpay_payment_id}` : ""}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="tabular text-sm font-medium">{formatINR(inv.total)}</span>
                    <InvoiceBadge invoice={inv} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {tenant && tenant.status === "active" && (
        <Link
          href="/tenant/move-out"
          className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-sm hover:bg-surface-2"
        >
          <span>
            <span className="block font-medium">
              Security deposit: {formatRupees(tenant.deposit_amount)}{" "}
              <Badge tone={tenant.deposit_status === "held" ? "success" : "warning"}>
                {tenant.deposit_status === "held" ? "received" : "not paid yet"}
              </Badge>
            </span>
            <span className="mt-0.5 block text-xs text-muted">
              {tenant.last_day ? "See how your refund is worked out" : "Planning to leave? Give notice and see your refund"}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
        </Link>
      )}
    </>
  );
}
