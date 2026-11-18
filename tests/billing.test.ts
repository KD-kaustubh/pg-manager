import { describe, expect, it } from "vitest";
import {
  addDays,
  daysInMonth,
  diffDays,
  invoiceState,
  monthStart,
  previousMonth,
  proratedRent,
  splitByWeights,
  splitElectricity,
  splitElectricityByDays,
  splitPaise,
  stayDays,
  todayIST,
  toPaise,
} from "../lib/billing";

describe("splitPaise", () => {
  it("splits evenly when divisible", () => {
    expect(splitPaise(300, 3)).toEqual([100, 100, 100]);
  });
  it("gives leftover paise to the first shares and keeps the exact total", () => {
    const shares = splitPaise(1000, 3);
    expect(shares).toEqual([334, 333, 333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1000);
  });
  it("returns no shares for an empty room", () => {
    expect(splitPaise(500, 0)).toEqual([]);
  });
  it("rejects fractional paise", () => {
    expect(() => splitPaise(10.5, 2)).toThrow();
  });
});

describe("splitByWeights", () => {
  it("matches an equal split when weights are equal", () => {
    expect(splitByWeights(1000, [1, 1, 1])).toEqual(splitPaise(1000, 3));
  });
  it("splits in proportion to days and keeps the exact total", () => {
    const shares = splitByWeights(100000, [30, 6]);
    expect(shares).toEqual([83333, 16667]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100000);
  });
  it("gives leftover paise to the largest remainders, earlier entries first on a tie", () => {
    // exact shares 16.67, 16.67, 66.67: floors are 16, 16, 66 and 2 paise are left over
    expect(splitByWeights(100, [1, 1, 4])).toEqual([17, 17, 66]);
  });
  it("gives nothing to someone who stayed zero days", () => {
    expect(splitByWeights(900, [30, 0, 30])).toEqual([450, 0, 450]);
  });
  it("returns zeros when nobody stayed", () => {
    expect(splitByWeights(900, [0, 0])).toEqual([0, 0]);
  });
});

describe("splitElectricity", () => {
  it("computes units, total and equal shares", () => {
    const s = splitElectricity(1200, 1342, 9, 2);
    expect(s.units).toBe(142);
    expect(s.total).toBe(1278);
    expect(s.shares).toEqual([639, 639]);
    expect(s.perHeadUnits).toBe(71);
  });
  it("puts the whole bill on a single occupant", () => {
    expect(splitElectricity(980, 1051, 9, 1).shares).toEqual([639]);
  });
  it("rounds to paise and the shares add up to the bill", () => {
    const s = splitElectricity(2310, 2525, 8.5, 3); // 215 units * 8.5 = 1827.50
    expect(s.total).toBe(1827.5);
    expect(s.shares).toEqual([609.17, 609.17, 609.16]);
    expect(s.shares.reduce((a, b) => toPaise(b) + a, 0)).toBe(182750);
  });
  it("handles decimal readings", () => {
    const s = splitElectricity(100.4, 150.9, 7.25, 2); // 50.5 units → 366.125 → 366.13
    expect(s.units).toBe(50.5);
    expect(s.total).toBe(366.13);
    expect(s.shares).toEqual([183.07, 183.06]);
  });
  it("has no shares when nobody lives in the room", () => {
    const s = splitElectricity(10, 20, 9, 0);
    expect(s.total).toBe(90);
    expect(s.shares).toEqual([]);
  });
  it("rejects a reading that goes backwards", () => {
    expect(() => splitElectricity(200, 100, 9, 2)).toThrow();
  });
});

describe("electricity by days", () => {
  it("charges someone who left early only for their days", () => {
    // 100 units x Rs 9 = Rs 900; one person for all 30 days, one for 6 days
    const s = splitElectricityByDays(0, 100, 9, [30, 6]);
    expect(s.total).toBe(900);
    expect(s.shares).toEqual([750, 150]);
  });
  it("matches the equal split when everyone stayed all month", () => {
    expect(splitElectricityByDays(2310, 2525, 8.5, [30, 30, 30]).shares).toEqual(
      splitElectricity(2310, 2525, 8.5, 3).shares,
    );
  });
});

describe("days stayed and prorated rent", () => {
  it("knows month lengths, including leap February", () => {
    expect(daysInMonth("2026-11-01")).toBe(30);
    expect(daysInMonth("2026-02-01")).toBe(28);
    expect(daysInMonth("2028-02-01")).toBe(29);
  });
  it("counts days for a full month, a move-in month and a final month", () => {
    expect(stayDays("2026-11-01", "2026-06-10", null)).toBe(30);
    expect(stayDays("2026-11-01", "2026-11-21", null)).toBe(10);
    expect(stayDays("2026-11-01", "2026-07-01", "2026-11-06")).toBe(6);
    expect(stayDays("2026-12-01", "2026-07-01", "2026-11-06")).toBe(0);
    expect(stayDays("2026-10-01", "2026-11-21", null)).toBe(0);
  });
  it("charges rent only for the days stayed", () => {
    expect(proratedRent(9500, "2026-11-01", "2026-07-01", "2026-11-06")).toBe(1900);
    expect(proratedRent(9500, "2026-11-01", "2026-07-01", null)).toBe(9500);
    expect(proratedRent(7000, "2026-12-01", "2026-12-22", null)).toBe(2258.06); // 10 of 31 days
    expect(proratedRent(9000, "2028-02-01", "2028-02-15", null)).toBe(4655.17); // 15 of 29 days
  });
  it("does date arithmetic on plain dates", () => {
    expect(addDays("2026-11-08", 30)).toBe("2026-12-08");
    expect(diffDays("2026-10-12", "2026-11-06")).toBe(25);
    expect(todayIST(new Date("2026-11-10T20:00:00Z"))).toBe("2026-11-11"); // already the 11th in India
  });
});

describe("months and invoice state", () => {
  it("normalises month inputs", () => {
    expect(monthStart("2026-11")).toBe("2026-11-01");
    expect(monthStart(new Date(2026, 0, 31))).toBe("2026-01-01");
    expect(previousMonth("2026-01-01")).toBe("2025-12-01");
  });
  it("marks unpaid invoices past the due date as overdue", () => {
    const today = "2026-11-10";
    expect(invoiceState({ status: "due", due_date: "2026-11-05" }, today)).toBe("overdue");
    expect(invoiceState({ status: "due", due_date: "2026-11-15" }, today)).toBe("due");
    expect(invoiceState({ status: "paid", due_date: "2026-11-05" }, today)).toBe("paid");
  });
});
