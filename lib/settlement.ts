// Deposit settlement when a tenant leaves. Pure, so it can run on the server,
// in the tenant's live preview, and in tests.
//
// Rule: the maintenance charge is never refunded. From what is left we take
// rent for any missing notice days, unpaid bills (including the final
// electricity bill) and other deductions. Rent already paid for days after
// the tenant left is given back.

import { proratedRent, round2 } from "@/lib/billing";

export type BillForSettlement = {
  month: string;
  status: "due" | "paid";
  rent_amount: number;
  electricity_amount: number;
  total: number;
  /** captured payments against this bill so far */
  paid: number;
};

/**
 * What the tenant still owes on their bills, what they get back for rent paid past
 * their last day, and electricity charged but not yet billed.
 * Before check-out the final bill is previewed by days stayed, as check-out will correct it.
 */
export function billFigures(
  bills: BillForSettlement[],
  t: { monthlyRent: number; moveIn: string; end: string | null; checkedOut: boolean },
  chargedElectricity: number,
) {
  let unpaidDues = 0;
  let rentCredit = 0;
  let billedElectricity = 0;
  for (const b of bills) {
    billedElectricity += b.electricity_amount;
    const fairRent = t.end ? Math.min(b.rent_amount, proratedRent(t.monthlyRent, b.month, t.moveIn, t.end)) : b.rent_amount;
    if (b.status === "paid") {
      rentCredit += b.rent_amount - fairRent;
      continue;
    }
    const owed = (t.checkedOut ? b.total : fairRent + b.electricity_amount) - b.paid;
    if (owed > 0) unpaidDues += owed;
    else rentCredit -= owed;
  }
  return {
    unpaidDues: round2(unpaidDues),
    rentCredit: round2(rentCredit),
    unbilledElectricity: Math.max(0, round2(chargedElectricity - billedElectricity)),
  };
}

export type Deduction = { label: string; amount: number };

export type SettlementInput = {
  deposit: number; // deposit actually received (0 if it never was)
  maintenanceFee: number;
  monthlyRent: number;
  noticeDaysRequired: number;
  noticeDaysGiven: number;
  waiveShortNotice?: boolean;
  unpaidDues?: number;
  unbilledElectricity?: number;
  rentCredit?: number;
  otherDeductions?: Deduction[];
};

export type Settlement = {
  refundable: number; // deposit minus maintenance
  shortNoticeDays: number;
  shortNoticeAmount: number; // 0 when waived
  shortNoticeWaived: boolean;
  unpaidDues: number;
  unbilledElectricity: number;
  rentCredit: number;
  otherTotal: number;
  totalDeductions: number;
  refund: number; // negative means the tenant owes this much
  tenantOwes: number;
};

export function shortNoticeDays(required: number, given: number) {
  return Math.max(0, required - Math.max(0, given));
}

/** Rent for the missing notice days, at monthly rent ÷ 30 per day. */
export function shortNoticeCharge(monthlyRent: number, required: number, given: number) {
  return round2((shortNoticeDays(required, given) * monthlyRent) / 30);
}

export function computeSettlement(input: SettlementInput): Settlement {
  const days = shortNoticeDays(input.noticeDaysRequired, input.noticeDaysGiven);
  const waived = Boolean(input.waiveShortNotice) && days > 0;
  const shortNoticeAmount = waived ? 0 : shortNoticeCharge(input.monthlyRent, input.noticeDaysRequired, input.noticeDaysGiven);
  const unpaidDues = round2(input.unpaidDues ?? 0);
  const unbilledElectricity = round2(input.unbilledElectricity ?? 0);
  const rentCredit = round2(input.rentCredit ?? 0);
  const otherTotal = round2((input.otherDeductions ?? []).reduce((s, d) => s + d.amount, 0));
  const refundable = round2(input.deposit - input.maintenanceFee);
  const totalDeductions = round2(shortNoticeAmount + unpaidDues + unbilledElectricity + otherTotal);
  const refund = round2(refundable - totalDeductions + rentCredit);
  return {
    refundable,
    shortNoticeDays: days,
    shortNoticeAmount,
    shortNoticeWaived: waived,
    unpaidDues,
    unbilledElectricity,
    rentCredit,
    otherTotal,
    totalDeductions,
    refund,
    tenantOwes: refund < 0 ? round2(-refund) : 0,
  };
}
