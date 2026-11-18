import "server-only";
import { createClient } from "@/lib/supabase/server";
import { diffDays, monthStart, todayIST } from "@/lib/billing";
import { billFigures, computeSettlement, type Deduction, type Settlement } from "@/lib/settlement";

export type SettlementRow = {
  id: string;
  deposit: number;
  maintenance_fee: number;
  monthly_rent: number;
  notice_days_required: number;
  notice_days_given: number;
  short_notice_days: number;
  short_notice_amount: number;
  short_notice_waived: boolean;
  unpaid_dues: number;
  unbilled_electricity: number;
  rent_credit: number;
  other_deductions: Deduction[];
  refund_amount: number | null;
  status: "pending" | "finalised" | "refunded";
  finalised_at: string | null;
  refunded_at: string | null;
  refund_ref: string | null;
};

export type TenantForSettlement = {
  id: string;
  full_name: string;
  phone: string | null;
  status: "active" | "left";
  monthly_rent: number;
  deposit_amount: number;
  deposit_status: string;
  maintenance_fee: number;
  move_in: string;
  move_out: string | null;
  last_day: string | null;
  notice_given_on: string | null;
  room_id: string | null;
  roomNumber: string | null;
};

export type SettlementView = {
  tenant: TenantForSettlement;
  row: SettlementRow | null;
  /** Live figures from the bills (used while the settlement is still open). */
  live: { unpaidDues: number; unbilledElectricity: number; rentCredit: number };
  finalMonth: string | null;
  finalReadingIn: boolean;
  /** The breakdown to show: stored figures once finalised, live ones before that. */
  calc: Settlement;
};

/**
 * Everything needed to show or finalise a tenant's deposit settlement.
 * Works for staff and for the tenant themselves (RLS decides what each can read).
 * For a tenant who is still staying, pass the planned last day and the PG's notice period for a preview.
 */
export async function loadSettlement(
  tenantId: string,
  preview?: { lastDay: string; noticeDaysRequired: number },
): Promise<SettlementView | null> {
  const supabase = await createClient();
  const [{ data: t }, { data: row }, { data: invoices }, { data: charges }] = await Promise.all([
    supabase
      .from("tenants")
      .select(
        "id, full_name, phone, status, monthly_rent, deposit_amount, deposit_status, maintenance_fee, move_in, move_out, last_day, notice_given_on, room_id, rooms(number)",
      )
      .eq("id", tenantId)
      .maybeSingle(),
    supabase.from("deposit_settlements").select("*").eq("tenant_id", tenantId).maybeSingle(),
    supabase
      .from("invoices")
      .select("month, rent_amount, electricity_amount, total, status, payments(amount, status)")
      .eq("tenant_id", tenantId)
      .order("month"),
    supabase.from("electricity_charges").select("amount").eq("tenant_id", tenantId),
  ]);
  if (!t) return null;

  const room = t.rooms as unknown as { number: string } | null;
  const tenant: TenantForSettlement = {
    id: t.id,
    full_name: t.full_name,
    phone: t.phone,
    status: t.status,
    monthly_rent: Number(t.monthly_rent),
    deposit_amount: Number(t.deposit_amount),
    deposit_status: t.deposit_status,
    maintenance_fee: Number(t.maintenance_fee),
    move_in: t.move_in,
    move_out: t.move_out,
    last_day: t.last_day,
    notice_given_on: t.notice_given_on,
    room_id: t.room_id,
    roomNumber: room?.number ?? null,
  };

  const end = tenant.move_out ?? preview?.lastDay ?? tenant.last_day;
  const bills = (invoices ?? []).map((i) => ({
    month: i.month,
    status: i.status,
    rent_amount: Number(i.rent_amount),
    electricity_amount: Number(i.electricity_amount),
    total: Number(i.total),
    paid: ((i.payments ?? []) as { amount: number; status: string }[])
      .filter((p) => p.status === "captured")
      .reduce((s, p) => s + Number(p.amount), 0),
  }));
  const { unpaidDues, rentCredit, unbilledElectricity } = billFigures(
    bills,
    { monthlyRent: tenant.monthly_rent, moveIn: tenant.move_in, end, checkedOut: tenant.status === "left" },
    (charges ?? []).reduce((s, c) => s + Number(c.amount), 0),
  );

  const finalMonth = end ? monthStart(end) : null;
  let finalReadingIn = false;
  if (finalMonth && tenant.room_id) {
    const { count } = await supabase
      .from("meter_readings")
      .select("id", { count: "exact", head: true })
      .eq("room_id", tenant.room_id)
      .eq("month", finalMonth);
    finalReadingIn = (count ?? 0) > 0;
  }

  const s = row
    ? ({
        ...row,
        deposit: Number(row.deposit),
        maintenance_fee: Number(row.maintenance_fee),
        monthly_rent: Number(row.monthly_rent),
        short_notice_amount: Number(row.short_notice_amount),
        unpaid_dues: Number(row.unpaid_dues),
        unbilled_electricity: Number(row.unbilled_electricity),
        rent_credit: Number(row.rent_credit),
        refund_amount: row.refund_amount === null ? null : Number(row.refund_amount),
        other_deductions: (row.other_deductions ?? []) as Deduction[],
      } as SettlementRow)
    : null;

  let calc: Settlement;
  if (s && s.status !== "pending") {
    // locked in: show exactly what was stored
    calc = computeSettlement({
      deposit: s.deposit,
      maintenanceFee: s.maintenance_fee,
      monthlyRent: s.monthly_rent,
      noticeDaysRequired: s.notice_days_required,
      noticeDaysGiven: s.notice_days_given,
      waiveShortNotice: s.short_notice_waived,
      unpaidDues: s.unpaid_dues,
      unbilledElectricity: s.unbilled_electricity,
      rentCredit: s.rent_credit,
      otherDeductions: s.other_deductions,
    });
  } else if (s) {
    calc = computeSettlement({
      deposit: s.deposit,
      maintenanceFee: s.maintenance_fee,
      monthlyRent: s.monthly_rent,
      noticeDaysRequired: s.notice_days_required,
      noticeDaysGiven: s.notice_days_given,
      unpaidDues,
      unbilledElectricity,
      rentCredit,
    });
  } else {
    const lastDay = end ?? todayIST();
    calc = computeSettlement({
      deposit: tenant.deposit_status === "held" ? tenant.deposit_amount : 0,
      maintenanceFee: tenant.maintenance_fee,
      monthlyRent: tenant.monthly_rent,
      noticeDaysRequired: preview?.noticeDaysRequired ?? 30,
      noticeDaysGiven: Math.max(0, diffDays(tenant.notice_given_on ?? todayIST(), lastDay)),
      unpaidDues,
      unbilledElectricity,
      rentCredit,
    });
  }

  return {
    tenant,
    row: s,
    live: { unpaidDues, unbilledElectricity, rentCredit },
    finalMonth,
    finalReadingIn,
    calc,
  };
}
