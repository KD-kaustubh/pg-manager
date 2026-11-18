"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { cancelNotice, giveNotice, type NoticeState } from "./actions";
import { addDays, diffDays, formatINR } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { computeSettlement } from "@/lib/settlement";
import { Button, Field, Input, Notice } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { SettlementBreakdown } from "@/components/settlement-breakdown";
import { useFormAction } from "@/components/use-form-action";

type Props = {
  today: string;
  monthlyRent: number;
  deposit: number; // deposit actually received
  maintenanceFee: number;
  noticeDays: number;
  noticeGivenOn: string | null;
  lastDay: string | null;
  unpaidDues: number;
  unbilledElectricity: number;
};

export function NoticeForm(p: Props) {
  const [state, onSubmit, pending] = useFormAction<NoticeState>(giveNotice, {});
  const [date, setDate] = useState(p.lastDay ?? addDays(p.today, p.noticeDays));
  const [cancelling, startCancel] = useTransition();
  const [cancelError, setCancelError] = useState<string | null>(null);

  const noticeFrom = p.noticeGivenOn ?? p.today;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= p.today;
  const given = valid ? Math.max(0, diffDays(noticeFrom, date)) : 0;
  const calc = computeSettlement({
    deposit: p.deposit,
    maintenanceFee: p.maintenanceFee,
    monthlyRent: p.monthlyRent,
    noticeDaysRequired: p.noticeDays,
    noticeDaysGiven: given,
    unpaidDues: p.unpaidDues,
    unbilledElectricity: p.unbilledElectricity,
  });
  const fullNoticeDay = addDays(noticeFrom, p.noticeDays);
  const changed = date !== p.lastDay;

  return (
    <div>
      <form onSubmit={onSubmit} className="space-y-4 p-4 sm:p-5">
        <Field
          label="Your last day here"
          hint={
            p.noticeGivenOn
              ? `You gave notice on ${formatDate(p.noticeGivenOn)}.`
              : `Notice counts from today. Pick ${formatDate(fullNoticeDay)} or later for the full ${p.noticeDays} days.`
          }
        >
          <Input type="date" name="last_day" required min={p.today} value={date} onChange={(e) => setDate(e.target.value)} className="max-w-56" />
        </Field>

        {valid && calc.shortNoticeDays > 0 && (
          <Notice tone="warning">
            That is {given} days&apos; notice, {calc.shortNoticeDays} short of {p.noticeDays}. Rent for the missing days (
            {formatINR(calc.shortNoticeAmount)}) will be taken from your deposit. Leave on {formatDate(fullNoticeDay)} or later to
            avoid this.
          </Notice>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton pending={pending} pendingText="Saving…" disabled={!valid || (!changed && Boolean(p.lastDay))}>
            {p.lastDay ? "Change my last day" : "Give notice"}
          </SubmitButton>
          {p.lastDay && (
            <Button
              type="button"
              variant="ghost"
              disabled={cancelling}
              onClick={() => {
                if (!confirm("Cancel your notice and keep staying?")) return;
                setCancelError(null);
                startCancel(async () => {
                  const res = await cancelNotice();
                  if (res.error) setCancelError(res.error);
                });
              }}
            >
              {cancelling && <Loader2 className="size-4 animate-spin" aria-hidden />}
              I&apos;m staying, cancel notice
            </Button>
          )}
        </div>
        {(state.error || cancelError) && <Notice tone="danger">{state.error ?? cancelError}</Notice>}
        {state.ok && !changed && <Notice tone="success">Saved. The manager has been told.</Notice>}
      </form>

      {valid && (
        <div className="border-t border-border">
          <div className="px-4 pt-4 text-sm font-semibold sm:px-5">Your deposit refund if you leave on {formatDate(date)}</div>
          <p className="px-4 pb-2 text-xs text-muted sm:px-5">
            Your last rent bill is cut to that day when you check out; anything you paid beyond it comes back here. Your final electricity bill is taken off when the meter is read.
          </p>
          <SettlementBreakdown
            calc={calc}
            deposit={p.deposit}
            maintenanceFee={p.maintenanceFee}
            noticeDaysRequired={p.noticeDays}
            noticeDaysGiven={given}
            electricityPending
            estimate
          />
        </div>
      )}
    </div>
  );
}
