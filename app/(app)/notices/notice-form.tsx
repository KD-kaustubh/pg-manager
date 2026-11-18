"use client";

import { useEffect, useRef } from "react";
import { postNotice, type NoticeBoardState } from "./actions";
import { Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";

export function NoticeForm() {
  const [state, onSubmit, pending] = useFormAction<NoticeBoardState>(postNotice, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);

  return (
    <form ref={ref} onSubmit={onSubmit} className="space-y-4 p-4 sm:p-5">
      <Field label="Title">
        <Input name="title" required maxLength={120} placeholder="e.g. No water tomorrow 10 am to 12 pm" />
      </Field>
      <Field label="Details (optional)">
        <Textarea name="body" maxLength={2000} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Show for">
          <Select name="days" defaultValue="7">
            <option value="1">1 day</option>
            <option value="3">3 days</option>
            <option value="7">1 week</option>
            <option value="30">1 month</option>
            <option value="">Until I delete it</option>
          </Select>
        </Field>
        <label className="flex items-center gap-2 self-end pb-2.5 text-sm">
          <input type="checkbox" name="pinned" className="size-4 accent-[var(--primary)]" />
          Pin to the top of tenants&apos; screens
        </label>
      </div>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      {state.ok && <Notice tone="success">Posted. {state.told ?? 0} tenants were notified in the app and by email.</Notice>}
      <SubmitButton pending={pending} pendingText="Posting…">
        Post notice
      </SubmitButton>
    </form>
  );
}
