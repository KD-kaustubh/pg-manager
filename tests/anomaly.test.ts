import { describe, expect, it } from "vitest";
import { scoreUsage, type UsageMonth } from "../lib/anomaly";

// ~6 units a day for one person, months of 30 days
const steady = (n: number, units = 180, days = 30): UsageMonth[] =>
  Array.from({ length: n }, (_, i) => ({ month: `2026-0${i + 3}-01`, units: units + (i % 2 ? 6 : -6), occupantDays: days }));

describe("electricity usage anomalies", () => {
  it("does not flag a normal month", () => {
    const s = scoreUsage(steady(5), { month: "2026-10-01", units: 186, occupantDays: 30 });
    expect(s?.flagged).toBe(false);
  });

  it("flags a month far above the room's own history, with the units it expected", () => {
    const s = scoreUsage(steady(4), { month: "2026-10-01", units: 392, occupantDays: 30 });
    expect(s?.flagged).toBe(true);
    expect(s?.expectedUnits).toBe(180);
    expect(s!.score).toBeGreaterThan(3.5);
  });

  it("does not flag a room that simply has more people in it", () => {
    // twice the units, but twice the occupant-days: same use per person
    const s = scoreUsage(steady(5), { month: "2026-10-01", units: 372, occupantDays: 60 });
    expect(s?.flagged).toBe(false);
  });

  it("needs at least three earlier months to judge", () => {
    expect(scoreUsage(steady(2), { month: "2026-10-01", units: 900, occupantDays: 30 })).toBeNull();
  });

  it("cannot score a month nobody stayed in", () => {
    expect(scoreUsage(steady(5), { month: "2026-10-01", units: 10, occupantDays: 0 })).toBeNull();
  });

  it("ignores empty months and months confirmed as real problems when building the baseline", () => {
    const history: UsageMonth[] = [
      ...steady(4),
      { month: "2026-07-01", units: 5, occupantDays: 0 }, // empty room
      { month: "2026-08-01", units: 600, occupantDays: 30, confirmed: true }, // a real leak, already fixed
    ];
    const s = scoreUsage(history, { month: "2026-10-01", units: 400, occupantDays: 30 });
    expect(s?.expectedUnits).toBe(180);
    expect(s?.flagged).toBe(true);
  });

  it("looks only at the last six months", () => {
    const old: UsageMonth[] = Array.from({ length: 6 }, (_, i) => ({ month: `2025-0${i + 1}-01`, units: 30, occupantDays: 30 }));
    const s = scoreUsage([...old, ...steady(6)], { month: "2026-10-01", units: 190, occupantDays: 30 });
    expect(s?.flagged).toBe(false);
    expect(s?.expectedUnits).toBe(180);
  });

  it("does not flag a tiny absolute change even if the ratio is large", () => {
    const tiny: UsageMonth[] = Array.from({ length: 5 }, (_, i) => ({ month: `2026-0${i + 3}-01`, units: 4, occupantDays: 30 }));
    const s = scoreUsage(tiny, { month: "2026-10-01", units: 20, occupantDays: 30 });
    expect(s?.flagged).toBe(false);
  });
});
