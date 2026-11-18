"use client";

import { useState, useTransition } from "react";
import { CalendarClock, FileText, IndianRupee, Loader2 } from "lucide-react";
import { documentUrl, markDepositReceived, recordNotice, recordPayment, type TenantActionState } from "./actions";
import { Button, Input, Notice, Select } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";

export function DocLink({ id, label }: { id: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() =>
        start(async () => {
          const url = await documentUrl(id);
          if (url) window.open(url, "_blank", "noopener");
          else alert("Could not open this document.");
        })
      }
      className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-1 text-xs text-muted hover:text-text"
    >
      {pending ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <FileText className="size-3" aria-hidden />}
      {label}
    </button>
  );
}

/** Record (or clear) a move-out notice a tenant gave in person. */
export function NoticeControl({
  tenantId,
  name,
  lastDay,
  today,
  suggested,
}: {
  tenantId: string;
  name: string;
  lastDay: string | null;
  today: string;
  suggested: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction<TenantActionState>(recordNotice, {});
  const [date, setDate] = useState(lastDay ?? suggested);

  if (!open) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Record move-out notice for ${name}`}>
        <CalendarClock className="size-3.5" aria-hidden />
        {lastDay ? "Change notice" : "Notice"}
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="w-full rounded-lg border border-border bg-surface-2/50 p-3 sm:w-72">
      <input type="hidden" name="tenant_id" value={tenantId} />
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">{name}&apos;s last day</span>
        <Input type="date" name="last_day" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <p className="mt-1 text-xs text-muted">Leave the date empty and save to clear the notice.</p>
      {state.error && (
        <div className="mt-2">
          <Notice tone="danger">{state.error}</Notice>
        </div>
      )}
      <div className="mt-2 flex gap-2">
        <SubmitButton size="sm" pending={pending} pendingText="Saving">
          Save
        </SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
        {state.ok && <span className="self-center text-xs text-success">Saved</span>}
      </div>
    </form>
  );
}

export type OwedBill = { id: string; label: string; owed: number };

/** Record rent paid in cash or by UPI straight to the owner. Part payments are allowed. */
export function PaymentControl({ name, bills }: { name: string; bills: OwedBill[] }) {
  const [open, setOpen] = useState(false);
  const [state, onSubmit, pending] = useFormAction<TenantActionState>(recordPayment, {});
  const [billId, setBillId] = useState(bills[0]?.id ?? "");
  const bill = bills.find((b) => b.id === billId) ?? bills[0];

  if (!open || !bill) {
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={`Record a payment from ${name}`}>
        <IndianRupee className="size-3.5" aria-hidden />
        Record payment
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit} className="w-full space-y-2 rounded-lg border border-border bg-surface-2/50 p-3 sm:w-72">
      {bills.length > 1 ? (
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Bill</span>
          <Select name="invoice_id" value={bill.id} onChange={(e) => setBillId(e.target.value)}>
            {bills.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </Select>
        </label>
      ) : (
        <input type="hidden" name="invoice_id" value={bill.id} />
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Amount (₹)</span>
          <Input key={bill.id} name="amount" type="number" inputMode="decimal" min="1" step="0.01" max={bill.owed} defaultValue={bill.owed} required />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Paid by</span>
          <Select name="method" defaultValue="cash">
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
          </Select>
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Receipt or UPI reference (optional)</span>
        <Input name="reference" maxLength={80} />
      </label>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      <div className="flex gap-2">
        <SubmitButton size="sm" pending={pending} pendingText="Saving">
          Save
        </SubmitButton>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Close
        </Button>
        {state.ok && <span className="self-center text-xs text-success">Saved</span>}
      </div>
    </form>
  );
}

/** Mark a deposit as handed over after the tenant moved in. */
export function DepositReceivedButton({ tenantId, name }: { tenantId: string; name: string }) {
  const [state, onSubmit, pending] = useFormAction<TenantActionState>(markDepositReceived, {});
  return (
    <form onSubmit={onSubmit} className="inline">
      <input type="hidden" name="tenant_id" value={tenantId} />
      <SubmitButton size="sm" variant="ghost" pending={pending} pendingText="Saving" aria-label={`Mark ${name}'s deposit as received`}>
        Deposit received
      </SubmitButton>
      {state.error && <span className="ml-2 text-xs text-danger">{state.error}</span>}
    </form>
  );
}
