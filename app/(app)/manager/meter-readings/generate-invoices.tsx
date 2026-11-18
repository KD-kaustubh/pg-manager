"use client";

import { useActionState } from "react";
import { FileText } from "lucide-react";
import { generateInvoices, type GenerateState } from "./actions";
import { Notice } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function GenerateInvoices({ month, missing }: { month: string; missing: number }) {
  const [state, action] = useActionState<GenerateState, FormData>(generateInvoices, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="month" value={month} />
      <SubmitButton variant={missing > 0 ? "primary" : "secondary"} pendingText="Creating…">
        <FileText className="size-4" aria-hidden />
        {missing > 0 ? `Create ${missing} rent bill${missing === 1 ? "" : "s"}` : "Bills created"}
      </SubmitButton>
      {state.ok && (
        <Notice tone="success">{state.created ? `${state.created} bills created.` : "Every tenant already has a bill."}</Notice>
      )}
      {state.error && <Notice tone="danger">{state.error}</Notice>}
    </form>
  );
}
