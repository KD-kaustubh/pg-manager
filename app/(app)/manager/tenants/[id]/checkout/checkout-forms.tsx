"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { checkOut, finaliseSettlement, markRefunded, type TenantActionState } from "../../actions";
import { diffDays, formatINR, monthLabel } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { computeSettlement } from "@/lib/settlement";
import { Button, Field, Input, Notice } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { SettlementBreakdown } from "@/components/settlement-breakdown";
import { useFormAction } from "@/components/use-form-action";

type Base = {
  tenantId: string;
  name: string;
  deposit: number;
  maintenanceFee: number;
  monthlyRent: number;
  noticeDaysRequired: number;
  unpaidDues: number;
  unbilledElectricity: number;
  rentCredit: number;
};

// ---------------------------------------------------------------- step 1: check out

export function CheckOutForm({
  base,
  today,
  moveIn,
  noticeGivenOn,
  plannedLastDay,
}: {
  base: Base;
  today: string;
  moveIn: string;
  noticeGivenOn: string | null;
  plannedLastDay: string | null;
}) {
  const [state, onSubmit, pending] = useFormAction<TenantActionState>(checkOut, {});
  const [date, setDate] = useState(plannedLastDay && plannedLastDay <= today ? plannedLastDay : today);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today && date >= moveIn;
  const given = valid ? Math.max(0, diffDays(noticeGivenOn ?? date, date)) : 0;
  const calc = computeSettlement({ ...base, noticeDaysGiven: given });

  return (
    <div>
      <form
        onSubmit={(e) => {
          if (!confirm(`Check out ${base.name} on ${formatDate(date)}? Their bed becomes vacant straight away.`)) {
            e.preventDefault();
            return;
          }
          onSubmit(e);
        }}
        className="space-y-4 p-4 sm:p-5"
      >
        <input type="hidden" name="tenant_id" value={base.tenantId} />
        <Field
          label="Day they left"
          hint={
            noticeGivenOn
              ? `Notice given on ${formatDate(noticeGivenOn)}${plannedLastDay ? `, planned last day ${formatDate(plannedLastDay)}` : ""}.`
              : "No notice was recorded, so the notice period counts as zero days."
          }
        >
          <Input type="date" name="date" required min={moveIn} max={today} value={date} onChange={(e) => setDate(e.target.value)} className="max-w-56" />
        </Field>
        {plannedLastDay && plannedLastDay > today && (
          <Notice tone="warning">
            Their planned last day is {formatDate(plannedLastDay)}. Checking out today means they left early, which shortens their
            notice.
          </Notice>
        )}
        {state.error && <Notice tone="danger">{state.error}</Notice>}
        <SubmitButton pending={pending} pendingText="Checking out…" disabled={!valid}>
          Check out {base.name}
        </SubmitButton>
      </form>
      {valid && (
        <div className="border-t border-border">
          <div className="px-4 pt-4 pb-2 text-sm font-semibold sm:px-5">What the settlement will look like</div>
          <SettlementBreakdown
            calc={calc}
            deposit={base.deposit}
            maintenanceFee={base.maintenanceFee}
            noticeDaysRequired={base.noticeDaysRequired}
            noticeDaysGiven={given}
            electricityPending
            estimate
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- step 2: finalise

export function FinaliseForm({
  base,
  noticeDaysGiven,
  finalMonth,
  finalReadingIn,
}: {
  base: Base;
  noticeDaysGiven: number;
  finalMonth: string | null;
  finalReadingIn: boolean;
}) {
  const [state, onSubmit, pending] = useFormAction<TenantActionState>(finaliseSettlement, {});
  const [waive, setWaive] = useState(false);
  const [withoutReading, setWithoutReading] = useState(false);
  const [rows, setRows] = useState<{ label: string; amount: string }[]>([]);

  const other = rows
    .map((r) => ({ label: r.label.trim(), amount: Number(r.amount) }))
    .filter((r) => r.label && Number.isFinite(r.amount) && r.amount > 0);
  const calc = computeSettlement({ ...base, noticeDaysGiven, waiveShortNotice: waive, otherDeductions: other });
  const shortDays = calc.shortNoticeDays;
  const blocked = !finalReadingIn && !withoutReading;

  return (
    <form
      onSubmit={(e) => {
        const what = calc.refund < 0 ? `${base.name} owes ${formatINR(calc.tenantOwes)}` : `refund ${formatINR(calc.refund)} to ${base.name}`;
        if (!confirm(`Lock in this settlement (${what})? It can't be changed afterwards.`)) {
          e.preventDefault();
          return;
        }
        onSubmit(e);
      }}
    >
      <input type="hidden" name="tenant_id" value={base.tenantId} />

      {!finalReadingIn && (
        <div className="space-y-3 border-b border-border p-4 sm:p-5">
          <Notice tone="warning">
            Room meter reading for {finalMonth ? monthLabel(finalMonth) : "the final month"} isn&apos;t in yet, so their last
            electricity share isn&apos;t known.{" "}
            {finalMonth && (
              <Link href={`/manager/meter-readings?month=${finalMonth.slice(0, 7)}`} className="font-medium underline">
                Enter the reading
              </Link>
            )}
          </Notice>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="without_reading"
              checked={withoutReading}
              onChange={(e) => setWithoutReading(e.target.checked)}
              className="mt-0.5 size-4 accent-[var(--primary)]"
            />
            <span>Settle now without it. I&apos;ll add their electricity as a deduction below if needed.</span>
          </label>
        </div>
      )}

      <div className="space-y-4 border-b border-border p-4 sm:p-5">
        {shortDays > 0 && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="waive" checked={waive} onChange={(e) => setWaive(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
            <span>
              Waive the short-notice charge
              <span className="block text-xs text-muted">
                They gave {noticeDaysGiven} of {base.noticeDaysRequired} days&apos; notice.
              </span>
            </span>
          </label>
        )}

        <div>
          <div className="mb-2 text-xs font-medium text-muted">Other deductions (damage, lost key, …)</div>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_7rem_auto] gap-2">
                <Input
                  name="other_label"
                  placeholder="What for"
                  maxLength={80}
                  value={r.label}
                  onChange={(e) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  aria-label={`Deduction ${i + 1} description`}
                />
                <Input
                  name="other_amount"
                  placeholder="₹"
                  inputMode="decimal"
                  value={r.amount}
                  onChange={(e) => setRows((cur) => cur.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                  className="tabular"
                  aria-label={`Deduction ${i + 1} amount`}
                />
                <button
                  type="button"
                  onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))}
                  className="grid size-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-danger-soft hover:text-danger"
                  aria-label={`Remove deduction ${i + 1}`}
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
            ))}
          </div>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => setRows((cur) => [...cur, { label: "", amount: "" }])}>
            <Plus className="size-3.5" aria-hidden /> Add deduction
          </Button>
        </div>
      </div>

      <SettlementBreakdown
        calc={calc}
        deposit={base.deposit}
        maintenanceFee={base.maintenanceFee}
        noticeDaysRequired={base.noticeDaysRequired}
        noticeDaysGiven={noticeDaysGiven}
        otherDeductions={other}
        electricityPending={!finalReadingIn}
        estimate={blocked}
      />

      <div className="flex flex-wrap items-center gap-3 border-t border-border p-4 sm:p-5">
        <SubmitButton pending={pending} pendingText="Saving…" disabled={blocked}>
          Finalise settlement
        </SubmitButton>
        {calc.unpaidDues > 0 && <span className="text-xs text-muted">Their unpaid bills will be marked as paid from the deposit.</span>}
        {state.error && <Notice tone="danger">{state.error}</Notice>}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- step 3: refund

export function RefundForm({ tenantId, owes, amount }: { tenantId: string; owes: boolean; amount: number }) {
  const [state, onSubmit, pending] = useFormAction<TenantActionState>(markRefunded, {});
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3 border-t border-border p-4 sm:p-5">
      <input type="hidden" name="tenant_id" value={tenantId} />
      <Field label={owes ? "Payment reference (optional)" : "UPI / bank reference (optional)"} className="w-full sm:w-64">
        <Input name="refund_ref" maxLength={80} placeholder="e.g. UPI ref 4123…" />
      </Field>
      <SubmitButton pending={pending} pendingText="Saving…">
        {owes ? `Mark ${formatINR(amount)} as received` : `Mark ${formatINR(amount)} as refunded`}
      </SubmitButton>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
    </form>
  );
}
