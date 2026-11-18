import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ExpenseCategory } from "@/lib/constants";
import { addDays, daysInMonth, monthStart, previousMonth, round2, todayIST } from "@/lib/billing";


export type MonthProfit = {
  month: string; // YYYY-MM-01
  rent: number; // rent and electricity actually collected (online, cash, or taken from deposits)
  maintenance: number; // non-refundable part of deposits from people who joined
  deductions: number; // short-notice charges and other deposit deductions kept
  income: number;
  expenses: number;
  profit: number;
  byCategory: Partial<Record<ExpenseCategory, number>>;
  boardBill: number; // electricity board bill entered as an expense
  electricityCharged: number; // electricity billed to tenants from meter readings for this month
};

/** The month (YYYY-MM-01) a timestamp falls in, in Indian time. */
const monthOf = (ts: string) => monthStart(todayIST(new Date(ts)));

/**
 * Money in and out for the last `count` months ending at `lastMonth`.
 * Income is counted when it is received, expenses on the day they were spent.
 */
export async function getProfit(lastMonth: string, count = 6): Promise<MonthProfit[]> {
  const months: string[] = [lastMonth];
  while (months.length < count) months.unshift(previousMonth(months[0]));
  const from = months[0];
  const to = addDays(lastMonth, daysInMonth(lastMonth) - 1);
  // timestamps are compared in UTC; widen by a day each side and bucket precisely below
  const fromTs = `${addDays(from, -1)}T00:00:00Z`;
  const toTs = `${addDays(to, 2)}T00:00:00Z`;

  const supabase = await createClient();
  const [{ data: payments }, { data: joined }, { data: settlements }, { data: expenses }, { data: readings }] = await Promise.all([
    supabase
      .from("payments")
      .select("amount, paid_at, invoice_id")
      .eq("status", "captured")
      .not("invoice_id", "is", null)
      .gte("paid_at", fromTs)
      .lt("paid_at", toTs),
    supabase.from("tenants").select("maintenance_fee, move_in").in("deposit_status", ["held", "refunded"]).gte("move_in", from).lte("move_in", to),
    supabase
      .from("deposit_settlements")
      .select("short_notice_amount, unbilled_electricity, rent_credit, other_deductions, finalised_at")
      .neq("status", "pending")
      .gte("finalised_at", fromTs)
      .lt("finalised_at", toTs),
    supabase.from("expenses").select("spent_on, category, amount").gte("spent_on", from).lte("spent_on", to),
    supabase.from("meter_readings").select("month, total_amount, occupants").gte("month", from).lte("month", lastMonth),
  ]);

  const rows = new Map<string, MonthProfit>(
    months.map((m) => [
      m,
      { month: m, rent: 0, maintenance: 0, deductions: 0, income: 0, expenses: 0, profit: 0, byCategory: {}, boardBill: 0, electricityCharged: 0 },
    ]),
  );

  for (const p of payments ?? []) {
    const r = p.paid_at ? rows.get(monthOf(p.paid_at)) : undefined;
    if (r) r.rent += Number(p.amount);
  }
  for (const t of joined ?? []) {
    const r = rows.get(monthStart(t.move_in));
    if (r) r.maintenance += Number(t.maintenance_fee);
  }
  for (const s of settlements ?? []) {
    const r = s.finalised_at ? rows.get(monthOf(s.finalised_at)) : undefined;
    if (!r) continue;
    const other = ((s.other_deductions ?? []) as { amount: number }[]).reduce((sum, d) => sum + Number(d.amount), 0);
    r.deductions += Number(s.short_notice_amount) + Number(s.unbilled_electricity) + other;
    // rent paid for days after the tenant left goes back to them
    r.rent -= Number(s.rent_credit);
  }
  for (const e of expenses ?? []) {
    const r = rows.get(monthStart(e.spent_on));
    if (!r) continue;
    const cat = e.category as ExpenseCategory;
    r.expenses += Number(e.amount);
    r.byCategory[cat] = round2((r.byCategory[cat] ?? 0) + Number(e.amount));
    if (cat === "electricity_board") r.boardBill += Number(e.amount);
  }
  for (const m of readings ?? []) {
    const r = rows.get(m.month);
    if (r && m.occupants > 0) r.electricityCharged += Number(m.total_amount);
  }

  return months.map((m) => {
    const r = rows.get(m)!;
    r.rent = round2(r.rent);
    r.deductions = round2(r.deductions);
    r.income = round2(r.rent + r.maintenance + r.deductions);
    r.expenses = round2(r.expenses);
    r.profit = round2(r.income - r.expenses);
    r.electricityCharged = round2(r.electricityCharged);
    return r;
  });
}
