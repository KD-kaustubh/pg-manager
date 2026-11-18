"use client";

import { useActionState, useEffect, useRef } from "react";
import { raiseComplaint, type FormState } from "./actions";
import { COMPLAINT_CATEGORIES } from "@/lib/constants";
import { Field, Notice, Select, Textarea } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function ComplaintForm() {
  const [state, action] = useActionState<FormState, FormData>(raiseComplaint, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={action} className="space-y-4 p-4 sm:p-5">
      <Field label="What is it about?">
        <Select name="category" required defaultValue="">
          <option value="" disabled>
            Choose a category
          </option>
          {COMPLAINT_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
      </Field>
      <Field label="Describe the problem">
        <Textarea name="description" required minLength={3} maxLength={2000} placeholder="e.g. The bathroom tap has been leaking since yesterday" />
      </Field>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      {state.ok && <Notice tone="success">Complaint sent. The manager has been notified.</Notice>}
      <SubmitButton pendingText="Sending…">Raise complaint</SubmitButton>
    </form>
  );
}
