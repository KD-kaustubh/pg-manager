import { Download, ReceiptIndianRupee } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getLedger } from "@/lib/accounts";
import Link from "next/link";
import { formatINR, formatRupees, monthLabel, monthStart, todayIST } from "@/lib/billing";
import { getProfit } from "@/lib/profit";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/constants";
import { ProfitChart } from "@/components/profit-chart";
import { SendReminders } from "./reminders";
import { formatDate } from "@/lib/format";
import { buttonClass, Card, CardHeader, EmptyState, Input, PageHeader, Stat } from "@/components/ui";
import { InvoiceBadge } from "@/components/invoice-badge";
import { NumberTicker } from "@/components/magicui/number-ticker";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireRole("owner");
  const sp = await searchParams;
  const month = monthStart(sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : todayIST());
  const [{ rows, totals }, profit] = await Promise.all([getLedger(month), getProfit(month, 6)]);
  const pct = totals.billed ? Math.round((totals.collected / totals.billed) * 100) : 0;
  const thisMonth = profit[profit.length - 1];
  const categories = (Object.entries(thisMonth.byCategory) as [ExpenseCategory, number][]).sort((a, b) => b[1] - a[1]);

  return (
    <>
      <PageHeader
        title="Accounts"
        description={`Rent and deposits for ${monthLabel(month)}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <form className="flex items-center gap-2">
              <Input type="month" name="month" defaultValue={month.slice(0, 7)} className="w-40" aria-label="Month" />
              <button className={buttonClass("secondary")}>Go</button>
            </form>
            {rows.length > 0 && (
              <a href={`/owner/accounts/export?month=${month.slice(0, 7)}`} className={buttonClass("secondary")}>
                <Download className="size-4" aria-hidden /> CSV
              </a>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Collected" value={<NumberTicker value={totals.collected} prefix="₹" decimalPlaces={2} />} sub={`${totals.paidCount} of ${rows.length} paid`} tone="success" />
        <Stat label="Still to collect" value={<NumberTicker value={totals.pending} prefix="₹" decimalPlaces={2} />} sub={`out of ${formatINR(totals.billed)} billed`} />
        <Stat
          label="Overdue"
          value={formatINR(totals.overdue)}
          sub={totals.overdueCount ? `${totals.overdueCount} tenant${totals.overdueCount === 1 ? "" : "s"} past the due date` : "Nobody is late"}
          tone={totals.overdueCount ? "danger" : undefined}
        />
        <Stat
          label="Deposits held"
          value={formatINR(totals.depositsHeld)}
          sub={totals.depositsPendingCount ? `${formatINR(totals.depositsPending)} not received yet` : "All received"}
        />
      </div>

      {rows.length > 0 && (
        <Card className="mt-3 p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="font-medium">{pct}% collected</span>
            <span className="tabular text-xs text-muted">
              Rent {formatINR(totals.rent)} · electricity {formatINR(totals.electricity)}
            </span>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${pct}% of the month's bills collected`}>
            <div className="h-full bg-success" style={{ width: `${totals.billed ? (totals.collected / totals.billed) * 100 : 0}%` }} />
            <div className="h-full bg-danger/70" style={{ width: `${totals.billed ? (totals.overdue / totals.billed) * 100 : 0}%` }} />
          </div>
          <div className="mt-2 flex gap-4 text-xs text-muted">
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-success" />Paid</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-danger/70" />Overdue</span>
            <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-surface-2 ring-1 ring-border" />Due</span>
          </div>
        </Card>
      )}

      {/* ---------------------------------------------------------------- profit */}
      <h2 className="mt-8 mb-3 text-lg font-semibold">Profit</h2>
      <div className="grid grid-cols-3 gap-3">
        <Stat
          label="Money in"
          value={formatRupees(thisMonth.income)}
          sub={
            thisMonth.maintenance + thisMonth.deductions > 0
              ? `rent ${formatRupees(thisMonth.rent)} + ${formatRupees(thisMonth.maintenance + thisMonth.deductions)} from deposits`
              : "rent and electricity received"
          }
        />
        <Stat label="Money out" value={formatRupees(thisMonth.expenses)} sub={`${categories.length} ${categories.length === 1 ? "kind" : "kinds"} of expense`} />
        <Stat
          label={thisMonth.profit < 0 ? "Loss" : "Profit"}
          value={formatRupees(Math.abs(thisMonth.profit))}
          sub={
            thisMonth.profit < 0
              ? "spent more than came in so far"
              : thisMonth.income > 0
                ? `${Math.round((thisMonth.profit / thisMonth.income) * 100)}% of money in`
                : undefined
          }
          tone={thisMonth.profit < 0 ? "danger" : "success"}
        />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card className="p-4 sm:p-5">
          <h3 className="mb-3 text-sm font-semibold">Last 6 months</h3>
          <ProfitChart
            data={profit.map((p) => ({
              label: new Date(`${p.month}T00:00:00`).toLocaleDateString("en-IN", { month: "short" }),
              income: p.income,
              expenses: p.expenses,
            }))}
          />
        </Card>
        <Card>
          <CardHeader
            title={`Spent in ${monthLabel(month)}`}
            action={
              <Link href={`/manager/expenses?month=${month.slice(0, 7)}`} className="-my-2 inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline">
                All expenses
              </Link>
            }
          />
          {categories.length === 0 ? (
            <p className="p-4 text-sm text-muted sm:p-5">No expenses entered for this month yet.</p>
          ) : (
            <ul className="space-y-3 p-4 sm:p-5">
              {categories.map(([cat, amount]) => (
                <li key={cat}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span>{EXPENSE_CATEGORIES[cat]}</span>
                    <span className="tabular text-muted">{formatRupees(amount)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                    <div className="h-full rounded-full" style={{ width: `${(amount / categories[0][1]) * 100}%`, background: "var(--series-2)" }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(thisMonth.boardBill > 0 || thisMonth.electricityCharged > 0) && (
            <div className="border-t border-border p-4 text-sm sm:p-5">
              <div className="font-medium">Electricity check</div>
              <p className="tabular mt-1 text-muted">
                Board bill paid {formatRupees(thisMonth.boardBill)} · charged to tenants {formatRupees(thisMonth.electricityCharged)}
              </p>
              {thisMonth.boardBill > 0 && thisMonth.electricityCharged > 0 && (
                <p className={thisMonth.electricityCharged < thisMonth.boardBill ? "mt-1 text-xs text-warning" : "mt-1 text-xs text-muted"}>
                  {thisMonth.electricityCharged < thisMonth.boardBill
                    ? `You are covering ${formatRupees(thisMonth.boardBill - thisMonth.electricityCharged)} yourself (common areas, or a rate that is too low).`
                    : "Tenant charges cover the board bill."}
                </p>
              )}
            </div>
          )}
        </Card>
      </div>

      <Card className="mt-8">
        <CardHeader
          title="Tenant ledger"
          description={rows.length ? `${rows.length} bills` : undefined}
          action={<SendReminders unpaid={rows.filter((r) => r.state !== "paid").length} />}
        />
        {rows.length === 0 ? (
          <EmptyState icon={<ReceiptIndianRupee className="size-6" />} title={`No bills for ${monthLabel(month)}`}>
            The manager creates the month&apos;s rent bills from the Readings screen.
          </EmptyState>
        ) : (
          <>
            {/* phones: list */}
            <ul className="divide-y divide-border md:hidden">
              {rows.map((r) => (
                <li key={r.invoiceId} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{r.tenantName}</div>
                    <div className="text-xs text-muted">
                      {r.room ? `Room ${r.room}` : "—"} · {r.state === "paid" ? `paid ${formatDate(r.paidAt)}` : `due ${formatDate(r.dueDate)}`}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tabular text-sm font-medium">{formatINR(r.total)}</span>
                    <InvoiceBadge invoice={{ status: r.state === "paid" ? "paid" : "due", due_date: r.dueDate }} />
                  </div>
                </li>
              ))}
            </ul>
            {/* desktop: table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr className="border-b border-border">
                    <th className="px-5 py-2 font-medium">Tenant</th>
                    <th className="px-3 py-2 font-medium">Room</th>
                    <th className="px-3 py-2 text-right font-medium">Rent</th>
                    <th className="px-3 py-2 text-right font-medium">Electricity</th>
                    <th className="px-3 py-2 text-right font-medium">Total</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-5 py-2 font-medium">Paid on</th>
                  </tr>
                </thead>
                <tbody className="tabular divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.invoiceId}>
                      <td className="px-5 py-2.5 font-medium">{r.tenantName}</td>
                      <td className="px-3 py-2.5">{r.room ?? "—"}</td>
                      <td className="px-3 py-2.5 text-right">{formatINR(r.rent)}</td>
                      <td className="px-3 py-2.5 text-right">{formatINR(r.electricity)}</td>
                      <td className="px-3 py-2.5 text-right font-medium">{formatINR(r.total)}</td>
                      <td className="px-3 py-2.5">
                        <InvoiceBadge invoice={{ status: r.state === "paid" ? "paid" : "due", due_date: r.dueDate }} />
                      </td>
                      <td className="px-5 py-2.5 text-muted">
                        {r.paidAt ? formatDate(r.paidAt) : `due ${formatDate(r.dueDate)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="tabular border-t border-border font-medium">
                  <tr>
                    <td className="px-5 py-2.5" colSpan={2}>Total</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(totals.rent)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(totals.electricity)}</td>
                    <td className="px-3 py-2.5 text-right">{formatINR(totals.billed)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
