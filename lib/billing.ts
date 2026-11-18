// Pure billing helpers. The same rules run in SQL (split_electricity,
// generate_monthly_invoices); this copy powers live previews and the tests.

/** Split an amount in paise into n shares that add up exactly; earlier shares get the extra paise. */
export function splitPaise(totalPaise: number, n: number): number[] {
  if (!Number.isInteger(totalPaise) || totalPaise < 0) throw new Error("totalPaise must be a non-negative integer");
  if (!Number.isInteger(n) || n < 0) throw new Error("n must be a non-negative integer");
  if (n === 0) return [];
  const base = Math.floor(totalPaise / n);
  const extra = totalPaise % n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * Split an amount in paise in proportion to weights (e.g. days stayed). Largest-remainder
 * method, ties going to earlier entries, so the shares add up exactly. Same rule as the
 * SQL function split_electricity.
 */
export function splitByWeights(totalPaise: number, weights: number[]): number[] {
  if (!Number.isInteger(totalPaise) || totalPaise < 0) throw new Error("totalPaise must be a non-negative integer");
  if (weights.some((w) => !Number.isInteger(w) || w < 0)) throw new Error("weights must be non-negative integers");
  const total = weights.reduce((a, b) => a + b, 0);
  if (total === 0) return weights.map(() => 0);
  const base = weights.map((w) => Math.floor((totalPaise * w) / total));
  const left = totalPaise - base.reduce((a, b) => a + b, 0);
  const order = weights
    .map((w, i) => ({ i, frac: (totalPaise * w) % total }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < left; k++) base[order[k].i] += 1;
  return base;
}

export type ElectricitySplit = {
  units: number;
  total: number; // rupees
  perHeadUnits: number;
  shares: number[]; // rupees, one per occupant
};

/** Split a room's bill by the days each person stayed that month. */
export function splitElectricityByDays(prev: number, curr: number, ratePerUnit: number, days: number[]): ElectricitySplit {
  if (curr < prev) throw new Error("Current reading cannot be less than the previous reading");
  if (ratePerUnit < 0) throw new Error("Rate cannot be negative");
  const units = round2(curr - prev);
  const totalPaise = Math.round(units * ratePerUnit * 100);
  const billed = days.filter((d) => d > 0).length;
  return {
    units,
    total: totalPaise / 100,
    perHeadUnits: billed > 0 ? round2(units / billed) : 0,
    shares: splitByWeights(totalPaise, days).map((p) => p / 100),
  };
}

/** Equal split between n occupants (everyone stayed the whole month). */
export function splitElectricity(prev: number, curr: number, ratePerUnit: number, occupants: number): ElectricitySplit {
  return splitElectricityByDays(prev, curr, ratePerUnit, Array.from({ length: occupants }, () => 1));
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
export function formatINR(n: number | string | null | undefined) {
  return inr.format(Number(n ?? 0));
}

const inrWhole = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
/** Rupees without paise, for prices and round figures. */
export function formatRupees(n: number | string | null | undefined) {
  return inrWhole.format(Number(n ?? 0));
}

export function toPaise(rupees: number | string) {
  return Math.round(Number(rupees) * 100);
}

// ---------------------------------------------------------------- months

/** "2026-11" or a Date → "2026-11-01" */
export function monthStart(input: string | Date = new Date()): string {
  if (typeof input === "string") {
    const m = /^(\d{4})-(\d{2})/.exec(input);
    if (!m) throw new Error(`Bad month: ${input}`);
    return `${m[1]}-${m[2]}-01`;
  }
  const y = input.getFullYear();
  const mo = String(input.getMonth() + 1).padStart(2, "0");
  return `${y}-${mo}-01`;
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 2, 1);
  return monthStart(d);
}

export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

// ---------------------------------------------------------------- dates (plain YYYY-MM-DD strings)

const DAY = 86_400_000;
function utc(date: string) {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Today's date in India, whatever timezone the server runs in. */
export function todayIST(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return new Date(utc(date) + n * DAY).toISOString().slice(0, 10);
}

/** Whole days from a to b (b minus a). */
export function diffDays(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / DAY);
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Days a tenant stayed in a billing month. `end` is their last day, or null if still staying. */
export function stayDays(month: string, moveIn: string, end: string | null): number {
  const first = monthStart(month);
  const last = addDays(first, daysInMonth(first) - 1);
  const from = moveIn > first ? moveIn : first;
  const to = end && end < last ? end : last;
  return Math.max(0, diffDays(from, to) + 1);
}

/** Rent for a month, charged only for the days stayed. */
export function proratedRent(monthlyRent: number, month: string, moveIn: string, end: string | null): number {
  const days = stayDays(month, moveIn, end);
  return Math.round((toPaise(monthlyRent) * days) / daysInMonth(month)) / 100;
}

export type InvoiceState = "paid" | "due" | "overdue";
export function invoiceState(inv: { status: string; due_date: string }, today = todayIST()): InvoiceState {
  if (inv.status === "paid") return "paid";
  return inv.due_date < today ? "overdue" : "due";
}

/**
 * Which reminder a bill should get today, if any. Each kind is sent once per bill:
 * a heads-up in the 3 days before the due date, one on the day, one just after,
 * and a firmer one from 5 days overdue.
 */
export function reminderKind(dueDate: string, today: string): "before_due" | "due_today" | "overdue" | "overdue_5" | null {
  const daysLeft = diffDays(today, dueDate);
  if (daysLeft > 3) return null;
  if (daysLeft > 0) return "before_due";
  if (daysLeft === 0) return "due_today";
  if (daysLeft > -5) return "overdue";
  return "overdue_5";
}

/**
 * The reminders to send today: one per bill whose tenant can sign in. On the daily run each bill
 * gets the reminder for its stage; when the owner presses send, every unpaid bill gets one.
 */
export function planReminders<T extends { due_date: string; tenants: { profile_id: string | null } | null }>(
  bills: T[],
  today: string,
  manual: boolean,
) {
  return bills
    .map((inv) => ({ inv, kind: manual ? `manual_${today}` : reminderKind(inv.due_date, today) }))
    .filter((w): w is { inv: T; kind: string } => Boolean(w.inv.tenants?.profile_id && w.kind));
}
