// Flags a room whose electricity use jumps far above its own history. Pure, so it is unit-tested.
//
// Use is compared per occupant-day (units / days people stayed), so a room that gains a tenant is
// not flagged. The score is a robust z-score: distance from the median of recent months, in units
// of the median absolute deviation, which one odd month cannot drag around the way a mean can.

export type UsageMonth = {
  month: string; // YYYY-MM-01
  units: number;
  occupantDays: number;
  /** an owner confirmed this month was a real problem; it is kept out of later baselines */
  confirmed?: boolean;
};
export type UsageScore = { expectedUnits: number; score: number; flagged: boolean };

const BASELINE_MONTHS = 6;
const MIN_BASELINE = 3;
const FLAG_SCORE = 3.5;
const MIN_EXTRA_UNITS = 30; // ignore jumps too small to matter on a bill

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function scoreUsage(history: UsageMonth[], current: UsageMonth): UsageScore | null {
  if (current.occupantDays <= 0) return null;
  const baseline = history
    .filter((h) => h.month < current.month && h.occupantDays > 0 && !h.confirmed)
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-BASELINE_MONTHS)
    .map((h) => h.units / h.occupantDays);
  if (baseline.length < MIN_BASELINE) return null;

  const med = median(baseline);
  const mad = median(baseline.map((r) => Math.abs(r - med)));
  // 1.4826 x MAD estimates a standard deviation; the floor stops a very steady room from
  // turning a small wobble into a huge score
  const scale = Math.max(1.4826 * mad, 0.1 * med, 1e-6);
  const rate = current.units / current.occupantDays;
  const expectedUnits = Math.round(med * current.occupantDays);
  const score = Math.round(((rate - med) / scale) * 10) / 10;
  return { expectedUnits, score, flagged: score >= FLAG_SCORE && current.units - expectedUnits >= MIN_EXTRA_UNITS };
}
