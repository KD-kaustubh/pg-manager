import { ReceiptText, Trash2 } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addDays, daysInMonth, formatINR, formatRupees, monthLabel, monthStart, todayIST } from "@/lib/billing";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { buttonClass, Card, CardHeader, EmptyState, Input, PageHeader } from "@/components/ui";
import { deleteExpense } from "./actions";
import { ExpenseForm, ReceiptLink } from "./expense-form";

type Row = {
  id: string;
  spent_on: string;
  category: ExpenseCategory;
  amount: number;
  paid_to: string | null;
  note: string | null;
  receipt_path: string | null;
};

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireRole("manager", "owner");
  const sp = await searchParams;
  const today = todayIST();
  const month = monthStart(sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : today);

  const supabase = await createClient();
  const { data } = await supabase
    .from("expenses")
    .select("id, spent_on, category, amount, paid_to, note, receipt_path")
    .gte("spent_on", month)
    .lte("spent_on", addDays(month, daysInMonth(month) - 1))
    .order("spent_on", { ascending: false })
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as Row[];
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);

  const byCategory = Object.entries(
    rows.reduce<Record<string, number>>((acc, r) => {
      acc[r.category] = (acc[r.category] ?? 0) + Number(r.amount);
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const top = byCategory[0]?.[1] ?? 0;

  return (
    <>
      <PageHeader
        title="Expenses"
        description={`What the PG spent in ${monthLabel(month)}.`}
        action={
          <form className="flex items-center gap-2">
            <Input type="month" name="month" defaultValue={month.slice(0, 7)} className="w-40" aria-label="Month" />
            <button className={buttonClass("secondary")}>Go</button>
          </form>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-6">
          <Card className="h-fit">
            <CardHeader title="Add an expense" />
            <ExpenseForm today={today} />
          </Card>

          {byCategory.length > 0 && (
            <Card className="h-fit">
              <CardHeader title="Where it went" description={`${formatRupees(total)} in total`} />
              <ul className="space-y-3 p-4 sm:p-5">
                {byCategory.map(([cat, amount]) => (
                  <li key={cat}>
                    <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                      <span>{EXPENSE_CATEGORIES[cat as ExpenseCategory]}</span>
                      <span className="tabular text-muted">
                        {formatRupees(amount)} · {Math.round((amount / total) * 100)}%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <div className="h-full rounded-full" style={{ width: `${(amount / top) * 100}%`, background: "var(--series-2)" }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <Card className="h-fit">
          <CardHeader title={monthLabel(month)} description={rows.length ? `${rows.length} expenses · ${formatRupees(total)}` : undefined} />
          {rows.length === 0 ? (
            <EmptyState icon={<ReceiptText className="size-6" />} title="No expenses yet">
              Add groceries, gas, salaries and bills as you pay them, and the owner sees the month&apos;s profit.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{EXPENSE_CATEGORIES[r.category]}</div>
                    <div className="text-xs text-muted">
                      {formatDate(r.spent_on, { day: "numeric", month: "short" })}
                      {r.paid_to ? ` · ${r.paid_to}` : ""}
                      {r.note ? ` · ${r.note}` : ""}
                    </div>
                    {r.receipt_path && (
                      <div className="mt-1">
                        <ReceiptLink id={r.id} />
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="tabular text-sm font-medium">{formatINR(r.amount)}</span>
                    <form action={deleteExpense}>
                      <input type="hidden" name="id" value={r.id} />
                      <button
                        className="grid size-8 place-items-center rounded-md text-muted hover:bg-danger-soft hover:text-danger"
                        aria-label={`Delete ${EXPENSE_CATEGORIES[r.category]} expense of ${formatINR(r.amount)}`}
                        title="Delete"
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
