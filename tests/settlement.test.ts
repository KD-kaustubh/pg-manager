import { describe, expect, it } from "vitest";
import { billFigures, computeSettlement, shortNoticeCharge, shortNoticeDays } from "../lib/settlement";

// The house rule: Rs 5,000 deposit, Rs 1,000 of it is a maintenance charge that is never refunded.
const base = { deposit: 5000, maintenanceFee: 1000, monthlyRent: 7000, noticeDaysRequired: 30 };

describe("deposit settlement", () => {
  it("refunds 4,000 minus the final electricity bill when full notice is given", () => {
    const s = computeSettlement({ ...base, noticeDaysGiven: 30, unbilledElectricity: 450 });
    expect(s.refundable).toBe(4000);
    expect(s.shortNoticeDays).toBe(0);
    expect(s.shortNoticeAmount).toBe(0);
    expect(s.refund).toBe(3550);
    expect(s.tenantOwes).toBe(0);
  });

  it("gives more notice than needed no extra credit", () => {
    expect(computeSettlement({ ...base, noticeDaysGiven: 45 }).refund).toBe(4000);
  });

  it("charges rent for the missing notice days", () => {
    // 25 days' notice on Rs 9,500 rent: 5 days x 316.67
    const s = computeSettlement({ ...base, monthlyRent: 9500, noticeDaysGiven: 25 });
    expect(s.shortNoticeDays).toBe(5);
    expect(s.shortNoticeAmount).toBe(1583.33);
    expect(s.refund).toBe(2416.67);
  });

  it("shows what the tenant owes when deductions are more than the deposit", () => {
    // 10 days' notice on Rs 7,000 rent: 20 days x 233.33 = 4,666.67
    const s = computeSettlement({ ...base, noticeDaysGiven: 10, unbilledElectricity: 300 });
    expect(s.shortNoticeAmount).toBe(4666.67);
    expect(s.refund).toBe(-966.67);
    expect(s.tenantOwes).toBe(966.67);
  });

  it("charges the full notice period when no notice was given", () => {
    const s = computeSettlement({ ...base, noticeDaysGiven: 0 });
    expect(s.shortNoticeDays).toBe(30);
    expect(s.shortNoticeAmount).toBe(7000);
  });

  it("lets the manager waive the short-notice charge", () => {
    const s = computeSettlement({ ...base, noticeDaysGiven: 10, waiveShortNotice: true });
    expect(s.shortNoticeDays).toBe(20);
    expect(s.shortNoticeWaived).toBe(true);
    expect(s.shortNoticeAmount).toBe(0);
    expect(s.refund).toBe(4000);
  });

  it("takes unpaid bills and other deductions, and gives back rent paid for days not stayed", () => {
    const s = computeSettlement({
      ...base,
      noticeDaysGiven: 30,
      unpaidDues: 1900,
      unbilledElectricity: 212.5,
      rentCredit: 700,
      otherDeductions: [
        { label: "Broken window latch", amount: 250 },
        { label: "Lost key", amount: 150 },
      ],
    });
    expect(s.otherTotal).toBe(400);
    expect(s.totalDeductions).toBe(2512.5);
    expect(s.refund).toBe(2187.5);
  });

  it("still charges maintenance when the deposit was never received", () => {
    const s = computeSettlement({ ...base, deposit: 0, noticeDaysGiven: 30 });
    expect(s.refundable).toBe(-1000);
    expect(s.tenantOwes).toBe(1000);
  });

  it("exposes the short-notice helpers", () => {
    expect(shortNoticeDays(30, 17)).toBe(13);
    expect(shortNoticeDays(30, -3)).toBe(30);
    expect(shortNoticeCharge(9000, 30, 15)).toBe(4500);
  });
});

describe("bill figures for a settlement", () => {
  const t = { monthlyRent: 9000, moveIn: "2026-01-01" };
  const bill = (month: string, status: "due" | "paid", rent: number, elec: number, paid: number) => ({
    month, status, rent_amount: rent, electricity_amount: elec, total: rent + elec, paid,
  });

  it("owes only what is left after part payments", () => {
    const f = billFigures([bill("2026-11-01", "due", 9000, 400, 5000)], { ...t, end: "2026-11-30", checkedOut: true }, 400);
    expect(f.unpaidDues).toBe(4400);
    expect(f.rentCredit).toBe(0);
    expect(f.unbilledElectricity).toBe(0);
  });

  it("credits rent paid for days after leaving", () => {
    // paid the full November, left on the 10th: 20 of 30 days come back
    const f = billFigures([bill("2026-11-01", "paid", 9000, 0, 9000)], { ...t, end: "2026-11-10", checkedOut: true }, 0);
    expect(f.rentCredit).toBe(6000);
  });

  it("previews the final bill by days stayed before check-out", () => {
    const f = billFigures([bill("2026-11-01", "due", 9000, 0, 0)], { ...t, end: "2026-11-10", checkedOut: false }, 0);
    expect(f.unpaidDues).toBe(3000);
  });

  it("turns an overpaid bill into credit, never negative dues", () => {
    const f = billFigures([bill("2026-11-01", "due", 3000, 0, 5000)], { ...t, end: "2026-11-10", checkedOut: true }, 0);
    expect(f.unpaidDues).toBe(0);
    expect(f.rentCredit).toBe(2000);
  });

  it("counts electricity charged but not yet on a bill", () => {
    const f = billFigures([bill("2026-11-01", "paid", 9000, 300, 9300)], { ...t, end: "2026-11-30", checkedOut: true }, 750);
    expect(f.unbilledElectricity).toBe(450);
  });
});
