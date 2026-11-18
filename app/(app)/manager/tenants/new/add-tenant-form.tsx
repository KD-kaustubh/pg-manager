"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { addTenant, type AddTenantState } from "../actions";
import { DOC_TYPES } from "@/lib/constants";
import { formatRupees, todayIST } from "@/lib/billing";
import { Badge, Card, CardHeader, Field, Input, Notice, Select } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";

export type VacantBed = { id: string; label: string; type: string; rent: number };

function tempPassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function AddTenantForm({
  vacant,
  deposit,
  maintenance,
  noticeDays,
  prefill,
}: {
  vacant: VacantBed[];
  deposit: number;
  maintenance: number;
  noticeDays: number;
  prefill?: { bookingId: string; name: string; phone: string; email: string; bedId: string | null; moveIn: string | null; tokenPaid: number };
}) {
  const [state, onSubmit, pending] = useFormAction<AddTenantState>(addTenant, {});
  const [password, setPassword] = useState(tempPassword);
  const initialBed = prefill?.bedId && vacant.some((b) => b.id === prefill.bedId) ? prefill.bedId : "";
  const [bedId, setBedId] = useState(initialBed);
  const [rent, setRent] = useState(() => String(vacant.find((b) => b.id === initialBed)?.rent ?? ""));
  const bed = vacant.find((b) => b.id === bedId);
  const tokenPaid = prefill?.tokenPaid ?? 0;

  if (vacant.length === 0) {
    return <Notice tone="warning">Every bed is taken right now. Check someone out first to free a bed.</Notice>;
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-2">
      {prefill && <input type="hidden" name="booking_id" value={prefill.bookingId} />}
      <Card>
        <CardHeader title="Tenant details" />
        <div className="grid gap-4 p-4 sm:p-5">
          <Field label="Full name">
            <Input name="full_name" required autoComplete="off" defaultValue={prefill?.name} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone">
              <Input name="phone" type="tel" required inputMode="tel" placeholder="98xxxxxxxx" defaultValue={prefill?.phone} />
            </Field>
            <Field label="Email (used to sign in)">
              <Input name="email" type="email" required autoComplete="off" defaultValue={prefill?.email} />
            </Field>
          </div>
          <Field label="Temporary password" hint="Share this with the tenant. They sign in with their email and this password.">
            <div className="flex gap-2">
              <Input name="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} className="font-mono" />
              <button
                type="button"
                onClick={() => setPassword(tempPassword())}
                className="grid size-10 shrink-0 place-items-center rounded-lg border border-border text-muted hover:text-text"
                aria-label="Generate a new password"
              >
                <RefreshCw className="size-4" aria-hidden />
              </button>
            </div>
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader title="Bed and money" action={<Badge tone="success">Food included</Badge>} />
        <div className="grid gap-4 p-4 sm:p-5">
          <Field label={`Bed (${vacant.length} vacant)`} hint={bed ? `${bed.type} · price list: ${formatRupees(bed.rent)} a month` : undefined}>
            <Select
              name="bed_id"
              required
              value={bedId}
              onChange={(e) => {
                setBedId(e.target.value);
                const b = vacant.find((x) => x.id === e.target.value);
                if (b) setRent(String(b.rent)); // rent follows the price list for the room type
              }}
            >
              <option value="" disabled>
                Choose a vacant bed
              </option>
              {vacant.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label} ({b.type})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Monthly rent (₹)" hint="From the price list. Change it only for a special deal.">
              <Input name="monthly_rent" inputMode="decimal" required value={rent} onChange={(e) => setRent(e.target.value)} className="tabular" />
            </Field>
            <Field label="Move-in date" hint="The first month is charged only from this day.">
              <Input name="move_in" type="date" required defaultValue={prefill?.moveIn ?? todayIST()} />
            </Field>
          </div>
          <Field label={`Security deposit: ${formatRupees(deposit)}`}>
            <Select name="deposit_status" defaultValue="held">
              <option value="held">Received</option>
              <option value="pending">Not paid yet</option>
            </Select>
          </Field>
          <Notice tone="primary">
            {tokenPaid > 0 && (
              <>
                They already paid a {formatRupees(tokenPaid)} token online, so collect {formatRupees(Math.max(0, deposit - tokenPaid))}{" "}
                more for the deposit.{" "}
              </>
            )}
            {formatRupees(maintenance)} of the deposit is a maintenance charge and is never refunded. The other{" "}
            {formatRupees(Math.max(0, deposit - maintenance))} is returned when they leave with {noticeDays} days&apos; notice,
            minus their final electricity bill.
          </Notice>
        </div>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader title="Documents" description="Images or PDF, up to 5 MB each. Stored privately; only managers and the owner can open them." />
        <div className="grid gap-4 p-4 sm:grid-cols-3 sm:p-5">
          {DOC_TYPES.map((d) => (
            <Field key={d.key} label={d.label}>
              <input
                type="file"
                name={`doc_${d.key}`}
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-primary-soft file:px-3 file:py-2 file:text-sm file:font-medium file:text-primary"
              />
            </Field>
          ))}
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-3 lg:col-span-2">
        <SubmitButton size="lg" pending={pending} pendingText="Adding tenant…">
          Add tenant
        </SubmitButton>
        {state.error && <Notice tone="danger">{state.error}</Notice>}
      </div>
    </form>
  );
}
