"use client";

import { useState } from "react";
import { CalendarCheck, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { requestVisit, startToken, type VisitState } from "./actions";
import { formatRupees } from "@/lib/billing";
import { openCheckout } from "@/lib/razorpay-client";
import { Button, Field, Input, Notice, Select, Textarea } from "@/components/ui";

export type TypeOption = { key: string; label: string; rent: number | null; vacant: number; nextFree: string | null };

export function BookingForm({
  slug,
  types,
  token,
  deposit,
  today,
  paymentsOn,
}: {
  slug: string;
  types: TypeOption[];
  token: number;
  deposit: number;
  today: string;
  paymentsOn: boolean;
}) {
  const firstFree = types.find((t) => t.vacant > 0) ?? types[0];
  const [type, setType] = useState(firstFree?.key ?? "");
  const [busy, setBusy] = useState<"visit" | "token" | null>(null);
  const [result, setResult] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [done, setDone] = useState<"visit" | "token" | null>(null);
  const chosen = types.find((t) => t.key === type);
  const canHold = paymentsOn && token > 0 && (chosen?.vacant ?? 0) > 0;

  async function submit(form: HTMLFormElement, mode: "visit" | "token") {
    if (!form.reportValidity()) return;
    const fd = new FormData(form);
    setBusy(mode);
    setResult(null);
    try {
      if (mode === "visit") {
        const res: VisitState = await requestVisit({}, fd);
        if (res.error) throw new Error(res.error);
        setDone("visit");
        return;
      }
      const order = await startToken(fd);
      if ("error" in order) throw new Error(order.error);
      const paid = await openCheckout(order, `Token to hold a bed (${chosen?.label ?? ""})`);
      if (!paid) {
        setResult({ tone: "danger", text: "Payment not completed. The bed is not held yet." });
        return;
      }
      const v = await fetch("/api/bookings/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(paid),
      });
      if (!v.ok) throw new Error((await v.json()).error ?? "Payment could not be confirmed");
      setDone("token");
    } catch (e) {
      setResult({ tone: "danger", text: e instanceof Error ? e.message : "Something went wrong" });
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <div className="flex flex-col items-center px-4 py-10 text-center">
        <CheckCircle2 className="size-10 text-success" aria-hidden />
        <p className="mt-3 text-base font-semibold">{done === "token" ? "Your bed is held" : "Request sent"}</p>
        <p className="mt-1 max-w-sm text-sm text-muted">
          {done === "token"
            ? `We received your ${formatRupees(token)} token. It comes off your ${formatRupees(deposit)} deposit when you move in. The manager will call you to confirm.`
            : "The manager will call you to confirm a time for your visit."}
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget, "visit");
      }}
      className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5"
    >
      <input type="hidden" name="slug" value={slug} />
      {/* honeypot: hidden from people, tempting for bots */}
      <div className="hidden" aria-hidden>
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <Field label="Room type" className="sm:col-span-2">
        <Select name="type" required value={type} onChange={(e) => setType(e.target.value)}>
          {types.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
              {t.rent ? ` · ${formatRupees(t.rent)}/month` : ""}
              {t.vacant > 0 ? ` · ${t.vacant} free` : t.nextFree ? ` · free from ${t.nextFree}` : " · full"}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Your name">
        <Input name="name" required minLength={2} maxLength={100} autoComplete="name" />
      </Field>
      <Field label="Mobile number">
        <Input name="phone" type="tel" inputMode="tel" required autoComplete="tel" placeholder="98xxxxxxxx" />
      </Field>
      <Field label="Email (optional)">
        <Input name="email" type="email" autoComplete="email" />
      </Field>
      <Field label="When do you want to move in?">
        <Input name="move_in_date" type="date" min={today} />
      </Field>
      <Field label="Best time to visit (optional)" className="sm:col-span-2">
        <Input name="visit_at" type="datetime-local" min={`${today}T00:00`} className="max-w-64" />
      </Field>
      <Field label="Anything we should know? (optional)" className="sm:col-span-2">
        <Textarea name="message" maxLength={500} placeholder="e.g. where you work or study, any questions" />
      </Field>

      {/* always in the page, so screen readers announce the result when it appears */}
      <div role="status" aria-live="polite" className="empty:hidden sm:col-span-2">
        {result && <Notice tone={result.tone}>{result.text}</Notice>}
      </div>

      <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center">
        <Button type="submit" size="lg" variant="primary" disabled={busy !== null}>
          {busy === "visit" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CalendarCheck className="size-4" aria-hidden />}
          Request a visit
        </Button>
        {canHold && (
          <Button
            type="button"
            size="lg"
            variant="secondary"
            disabled={busy !== null}
            onClick={(e) => submit(e.currentTarget.form!, "token")}
          >
            {busy === "token" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
            Pay {formatRupees(token)} to hold a bed
          </Button>
        )}
      </div>
      <p className="text-xs text-muted sm:col-span-2">
        {canHold
          ? `Visiting is free. The ${formatRupees(token)} token holds a bed until two days after your move-in date and comes off your deposit.`
          : "Visiting is free. We only use your number to call you about this request."}
      </p>
    </form>
  );
}
