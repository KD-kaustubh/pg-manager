"use client";

import { useEffect, useRef, useTransition } from "react";
import { FileText, Loader2 } from "lucide-react";
import { addExpense, receiptUrl, type ExpenseState } from "./actions";
import { EXPENSE_CATEGORIES } from "@/lib/constants";
import { Field, Input, Notice, Select } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";

export function ExpenseForm({ today }: { today: string }) {
  const [state, onSubmit, pending] = useFormAction<ExpenseState>(addExpense, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
      <Field label="What for">
        <Select name="category" required defaultValue="">
          <option value="" disabled>
            Choose a category
          </option>
          {Object.entries(EXPENSE_CATEGORIES).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Amount (₹)">
        <Input name="amount" inputMode="decimal" required className="tabular" />
      </Field>
      <Field label="Date">
        <Input name="spent_on" type="date" required max={today} defaultValue={today} />
      </Field>
      <Field label="Paid to (optional)">
        <Input name="paid_to" maxLength={100} placeholder="Shop or person" />
      </Field>
      <Field label="Note (optional)" className="sm:col-span-2">
        <Input name="note" maxLength={300} />
      </Field>
      <Field label="Receipt photo or PDF (optional)" className="sm:col-span-2">
        <input
          type="file"
          name="receipt"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-primary-soft file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary"
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton pending={pending} pendingText="Saving…">
          Add expense
        </SubmitButton>
        {state.error && <Notice tone="danger">{state.error}</Notice>}
        {state.ok && <Notice tone="success">Saved.</Notice>}
      </div>
    </form>
  );
}

export function ReceiptLink({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() =>
        start(async () => {
          const url = await receiptUrl(id);
          if (url) window.open(url, "_blank", "noopener");
        })
      }
      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
    >
      {pending ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <FileText className="size-3" aria-hidden />}
      Receipt
    </button>
  );
}
