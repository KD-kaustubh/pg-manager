"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Copy, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { addPhoto, removePhoto, saveDetails, saveListing, saveRates, saveRules, type SettingsState } from "./actions";
import { AMENITY_SUGGESTIONS, GENDERS, MAX_PHOTOS, SHARINGS } from "@/lib/constants";
import { formatRupees } from "@/lib/billing";
import type { PgSettings, RateMap } from "@/lib/pg";
import { Button, cn, Field, Input, Notice, Select, Textarea } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";

function Result({ state, saved = "Saved." }: { state: SettingsState; saved?: string }) {
  if (state.error) return <Notice tone="danger">{state.error}</Notice>;
  if (state.ok) return <Notice tone="success">{saved}</Notice>;
  return null;
}

export function DetailsForm({ pg }: { pg: PgSettings }) {
  const [state, onSubmit, pending] = useFormAction<SettingsState>(saveDetails, {});
  return (
    <form onSubmit={onSubmit} className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
      <Field label="PG name">
        <Input name="name" required maxLength={80} defaultValue={pg.name} />
      </Field>
      <Field label="Contact phone" hint="Shown on your public page">
        <Input name="phone" type="tel" inputMode="tel" defaultValue={pg.phone ?? ""} />
      </Field>
      <Field label="Address" className="sm:col-span-2">
        <Input name="address" maxLength={200} defaultValue={pg.address ?? ""} />
      </Field>
      <Field label="City">
        <Input name="city" maxLength={60} defaultValue={pg.city ?? ""} />
      </Field>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton pending={pending} pendingText="Saving…">
          Save details
        </SubmitButton>
        <Result state={state} />
      </div>
    </form>
  );
}

export function RulesForm({ pg }: { pg: PgSettings }) {
  const [state, onSubmit, pending] = useFormAction<SettingsState>(saveRules, {});
  const [deposit, setDeposit] = useState(String(pg.deposit_amount));
  const [maintenance, setMaintenance] = useState(String(pg.maintenance_fee));
  const [notice, setNotice] = useState(String(pg.notice_days));
  const refundable = Math.max(0, Number(deposit) - Number(maintenance));

  return (
    <form onSubmit={onSubmit} className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
      <Field label="Security deposit (₹)">
        <Input name="deposit_amount" inputMode="numeric" required value={deposit} onChange={(e) => setDeposit(e.target.value)} className="tabular" />
      </Field>
      <Field label="Maintenance charge (₹)" hint="Kept from the deposit. Never refunded.">
        <Input name="maintenance_fee" inputMode="numeric" required value={maintenance} onChange={(e) => setMaintenance(e.target.value)} className="tabular" />
      </Field>
      <Field label="Notice period (days)">
        <Input name="notice_days" inputMode="numeric" required value={notice} onChange={(e) => setNotice(e.target.value)} className="tabular" />
      </Field>
      <Field label="Rent due on day" hint="Day of the month, 1 to 28">
        <Input name="due_day" inputMode="numeric" required defaultValue={pg.due_day} className="tabular" />
      </Field>
      <Field label="Token advance (₹)" hint="Paid online to hold a bed; taken off the deposit">
        <Input name="token_amount" inputMode="numeric" required defaultValue={pg.token_amount} className="tabular" />
      </Field>
      <div className="sm:col-span-2 lg:col-span-3">
        <Notice tone="primary">
          Tenants pay a {formatRupees(deposit)} deposit. {formatRupees(maintenance)} is kept as maintenance. If they give{" "}
          {notice || 0} days&apos; notice they get back {formatRupees(refundable)}, minus their final electricity bill and
          anything else they owe. If they give less notice, rent for the missing days is also taken off.
        </Notice>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
        <SubmitButton pending={pending} pendingText="Saving…">
          Save rules
        </SubmitButton>
        <Result state={state} saved="Saved. New tenants get these rules; current tenants keep the ones they joined with." />
      </div>
    </form>
  );
}

export function RatesForm({ rates }: { rates: RateMap }) {
  const [state, onSubmit, pending] = useFormAction<SettingsState>(saveRates, {});
  return (
    <form onSubmit={onSubmit} className="p-4 sm:p-5">
      <div className="overflow-x-auto">
        <table className="w-full max-w-lg text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-2 pr-3 font-medium">Room type</th>
              <th className="px-2 py-2 font-medium">Non-AC (₹)</th>
              <th className="py-2 pl-2 font-medium">AC (₹)</th>
            </tr>
          </thead>
          <tbody>
            {SHARINGS.map((s) => (
              <tr key={s}>
                <td className="py-1.5 pr-3 font-medium whitespace-nowrap">{s === 1 ? "Single room" : `${s}-sharing`}</td>
                {(["non", "ac"] as const).map((k) => (
                  <td key={k} className={k === "non" ? "px-2 py-1.5" : "py-1.5 pl-2"}>
                    <Input
                      name={`rate_${s}_${k}`}
                      inputMode="numeric"
                      required
                      defaultValue={rates[`${s}-${k}`]}
                      className="tabular w-28"
                      aria-label={`${s}-sharing ${k === "ac" ? "AC" : "non-AC"} monthly rent`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted">
        Per person, per month, food included. Changing a price affects new tenants only; current tenants keep their rent.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <SubmitButton pending={pending} pendingText="Saving…">
          Save prices
        </SubmitButton>
        <Result state={state} />
      </div>
    </form>
  );
}

export function ListingForm({ pg, origin }: { pg: PgSettings; origin: string }) {
  const [state, onSubmit, pending] = useFormAction<SettingsState>(saveListing, {});
  const [amenities, setAmenities] = useState<string[]>(pg.amenities);
  const [custom, setCustom] = useState("");
  const [slug, setSlug] = useState(pg.slug ?? "");
  const options = [...new Set([...AMENITY_SUGGESTIONS, ...pg.amenities, ...amenities])];

  function toggle(a: string) {
    setAmenities((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));
  }
  function addCustom() {
    const v = custom.trim().slice(0, 40);
    if (v && !amenities.includes(v)) setAmenities((cur) => [...cur, v]);
    setCustom("");
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
      {amenities.map((a) => (
        <input key={a} type="hidden" name="amenities" value={a} />
      ))}
      <label className="flex items-start gap-3 sm:col-span-2">
        <input type="checkbox" name="listing_enabled" defaultChecked={pg.listing_enabled} className="mt-1 size-4 accent-[var(--primary)]" />
        <span>
          <span className="block text-sm font-medium">Show my PG on a public page</span>
          <span className="block text-xs text-muted">
            Anyone with the link can see your prices and free beds, and ask for a visit or pay a token to hold a bed. Tenant
            names are never shown.
          </span>
        </span>
      </label>
      <Field label="Link name" hint={`${origin}/p/${slug || "your-pg-name"}`}>
        <Input name="slug" required value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} maxLength={60} />
      </Field>
      <Field label="Who is it for?">
        <Select name="gender" defaultValue={pg.gender}>
          {Object.entries(GENDERS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="About the PG" className="sm:col-span-2">
        <Textarea name="description" maxLength={600} defaultValue={pg.description ?? ""} placeholder="What's nearby, who it suits, what makes it a good place to stay" />
      </Field>
      <div className="sm:col-span-2">
        <span className="mb-1.5 block text-xs font-medium text-muted">Amenities</span>
        <div className="flex flex-wrap gap-2">
          {options.map((a) => {
            const on = amenities.includes(a);
            return (
              <button
                key={a}
                type="button"
                onClick={() => toggle(a)}
                aria-pressed={on}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm transition-colors",
                  on ? "border-primary bg-primary-soft text-primary" : "border-border text-muted hover:text-text",
                )}
              >
                {on && <Check className="size-3.5" aria-hidden />}
                {a}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex max-w-sm gap-2">
          <Input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addCustom();
              }
            }}
            placeholder="Add another, e.g. Gym"
            maxLength={40}
            aria-label="Add another amenity"
          />
          <Button type="button" variant="secondary" onClick={addCustom}>
            Add
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <SubmitButton pending={pending} pendingText="Saving…">
          Save public page
        </SubmitButton>
        <Result state={state} />
      </div>
    </form>
  );
}

export function PhotosForm({ photos }: { photos: { path: string; url: string }[] }) {
  const [state, onSubmit, pending] = useFormAction<SettingsState>(addPhoto, {});
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [, start] = useTransition();

  return (
    <div className="p-4 sm:p-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {photos.map((p) => (
          <div key={p.path} className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-border bg-surface-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="PG photo" className="size-full object-cover" />
            <button
              type="button"
              disabled={removing !== null}
              onClick={() => {
                setRemoveError(null);
                setRemoving(p.path);
                start(async () => {
                  const res = await removePhoto(p.path);
                  if (res.error) setRemoveError(res.error);
                  setRemoving(null);
                });
              }}
              className="absolute top-1.5 right-1.5 grid size-8 place-items-center rounded-md bg-black/60 text-white hover:bg-black/80"
              aria-label="Remove photo"
            >
              {removing === p.path ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
            </button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <form ref={formRef} onSubmit={onSubmit} className="contents">
            <input
              ref={inputRef}
              type="file"
              name="photo"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={() => formRef.current?.requestSubmit()}
              aria-label="Choose a photo to add"
            />
            <button
              type="button"
              disabled={pending}
              onClick={() => inputRef.current?.click()}
              className="flex aspect-[4/3] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-sm text-muted hover:border-primary hover:text-primary"
            >
              {pending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <ImagePlus className="size-5" aria-hidden />}
              {pending ? "Uploading…" : "Add photo"}
            </button>
          </form>
        )}
      </div>
      <p className="mt-3 text-xs text-muted">
        Up to {MAX_PHOTOS} photos, JPG, PNG or WebP, 4 MB each. These are public: they appear on your public page.
      </p>
      {(state.error || removeError) && (
        <div className="mt-3">
          <Notice tone="danger">{state.error ?? removeError}</Notice>
        </div>
      )}
    </div>
  );
}

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          window.prompt("Copy this link", url);
        }
      }}
    >
      {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      {copied ? "Copied" : "Copy link"}
    </Button>
  );
}
