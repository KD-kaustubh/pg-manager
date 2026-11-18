"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { isPgPath } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { DOC_TYPES, MAX_DOC_BYTES } from "@/lib/constants";
import { computeSettlement, type Deduction } from "@/lib/settlement";
import { loadSettlement } from "@/lib/settlement-data";
import { formatINR, monthLabel, todayIST } from "@/lib/billing";
import { notifyOwner, notifyTenant } from "@/lib/notify";

function refreshTenantScreens() {
  revalidatePath("/manager/tenants", "layout");
  revalidatePath("/owner/vacancies");
  revalidatePath("/owner/accounts");
  revalidatePath("/manager/meter-readings");
}

/** Database errors raised by our own functions are written for people; pass those through. */
function dbMessage(message: string) {
  return message.replace(/^.*?(P0001|error):\s*/i, "");
}

// ---------------------------------------------------------------- add tenant

const TenantSchema = z.object({
  full_name: z.string().trim().min(2, "Enter the tenant's full name").max(100),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\- ]{10,15}$/, "Enter a valid phone number"),
  email: z.email("Enter a valid email").trim().toLowerCase(),
  password: z.string().min(8, "Temporary password must be at least 8 characters"),
  bed_id: z.uuid("Choose a vacant bed"),
  monthly_rent: z.coerce.number().positive("Enter the monthly rent"),
  deposit_status: z.enum(["pending", "held"]),
  move_in: z.iso.date("Enter the move-in date"),
  booking_id: z.uuid().optional(),
});

export type AddTenantState = { error?: string };

// the only file types accepted as ID documents; the stored name ends in the matching extension
const DOC_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

export async function addTenant(_: AddTenantState, formData: FormData): Promise<AddTenantState> {
  const session = await requireRole("manager", "owner");
  const parsed = TenantSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const files = DOC_TYPES.map((d) => ({ type: d.key, file: formData.get(`doc_${d.key}`) }))
    .filter((f): f is { type: (typeof DOC_TYPES)[number]["key"]; file: File } => f.file instanceof File && f.file.size > 0);
  for (const f of files) {
    if (f.file.size > MAX_DOC_BYTES) return { error: `${f.file.name} is larger than 5 MB` };
    if (!(f.file.type in DOC_EXT)) return { error: `${f.file.name} must be a JPG, PNG, WebP or PDF` };
  }

  // Check the bed through RLS: it must be in this PG and still empty.
  const supabase = await createClient();
  const [{ data: bed }, { data: pg }] = await Promise.all([
    supabase.from("beds").select("id, room_id, tenant_id").eq("id", v.bed_id).maybeSingle(),
    supabase.from("pgs").select("deposit_amount, maintenance_fee").eq("id", session.pgId).single(),
  ]);
  if (!bed || !pg) return { error: "That bed was not found" };
  if (bed.tenant_id) return { error: "That bed was just taken. Choose another one." };

  const admin = createAdminClient();
  const { data: created, error: userError } = await admin.auth.admin.createUser({
    email: v.email,
    password: v.password,
    email_confirm: true,
    user_metadata: { full_name: v.full_name },
  });
  if (userError || !created.user) {
    const msg = userError?.message ?? "Could not create the login";
    return { error: /already been registered|already exists/i.test(msg) ? "Someone already uses this email" : msg };
  }
  const userId = created.user.id;

  const rollback = async () => {
    await admin.auth.admin.deleteUser(userId); // cascades to the profile; the tenant row is removed separately
  };

  const { error: profileError } = await admin.from("profiles").insert({
    id: userId,
    pg_id: session.pgId,
    role: "tenant",
    full_name: v.full_name,
    phone: v.phone,
    email: v.email,
  });
  if (profileError) {
    await rollback();
    return { error: profileError.message };
  }

  // The deposit and maintenance charge come from the PG's rules, not from the form.
  const { data: tenant, error: tenantError } = await admin
    .from("tenants")
    .insert({
      pg_id: session.pgId,
      profile_id: userId,
      full_name: v.full_name,
      phone: v.phone,
      email: v.email,
      monthly_rent: v.monthly_rent,
      deposit_amount: pg.deposit_amount,
      maintenance_fee: pg.maintenance_fee,
      deposit_status: v.deposit_status,
      move_in: v.move_in,
      room_id: bed.room_id,
    })
    .select("id")
    .single();
  if (tenantError || !tenant) {
    await rollback();
    return { error: tenantError?.message ?? "Could not save the tenant" };
  }

  // Only take the bed if it is still empty (guards against two managers at once).
  const { data: taken } = await admin
    .from("beds")
    .update({ tenant_id: tenant.id })
    .eq("id", v.bed_id)
    .is("tenant_id", null)
    .select("id");
  if (!taken?.length) {
    await admin.from("tenants").delete().eq("id", tenant.id);
    await rollback();
    return { error: "That bed was just taken. Choose another one." };
  }

  for (const f of files) {
    const ext = DOC_EXT[f.file.type];
    const path = `${session.pgId}/${tenant.id}/${f.type}-${Date.now()}.${ext}`;
    const { error: upErr } = await admin.storage
      .from("tenant-docs")
      .upload(path, f.file, { contentType: f.file.type, upsert: false });
    if (upErr) continue; // the tenant is saved; a failed upload can be retried later
    await admin.from("tenant_documents").insert({
      tenant_id: tenant.id,
      doc_type: f.type,
      file_name: f.file.name.slice(0, 200),
      storage_path: path,
    });
  }

  if (v.booking_id) {
    // RLS keeps this to bookings of the manager's own PG
    await supabase.from("bookings").update({ status: "converted", tenant_id: tenant.id }).eq("id", v.booking_id);
    revalidatePath("/manager/bookings");
  }

  refreshTenantScreens();
  redirect(`/manager/tenants?added=${encodeURIComponent(v.full_name)}`);
}

// ---------------------------------------------------------------- notice

export type TenantActionState = { ok?: boolean; error?: string };

const NoticeSchema = z.object({ tenant_id: z.uuid(), last_day: z.iso.date("Pick the last day").or(z.literal("")) });

/** Record a notice a tenant gave in person, or clear it with an empty date. */
export async function recordNotice(_: TenantActionState, formData: FormData): Promise<TenantActionState> {
  await requireRole("manager", "owner");
  const parsed = NoticeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { error } = await supabase.rpc("give_notice_for", {
    p_tenant: parsed.data.tenant_id,
    p_last_day: parsed.data.last_day || null,
  });
  if (error) return { error: dbMessage(error.message) };
  refreshTenantScreens();
  return { ok: true };
}

// ---------------------------------------------------------------- money received in person

const PaymentSchema = z.object({
  invoice_id: z.uuid(),
  amount: z.coerce.number("Enter the amount received").positive("Enter the amount received").max(1_000_000),
  method: z.enum(["cash", "upi"]),
  reference: z.string().trim().max(80),
});

/** Record rent paid in cash or straight to the owner's UPI. Part payments are fine. */
export async function recordPayment(_: TenantActionState, formData: FormData): Promise<TenantActionState> {
  const session = await requireRole("manager", "owner");
  const parsed = PaymentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const supabase = await createClient();
  const { data: left, error } = await supabase.rpc("record_payment", {
    p_invoice: v.invoice_id,
    p_amount: v.amount,
    p_method: v.method,
    p_reference: v.reference,
  });
  if (error) return { error: dbMessage(error.message) };

  const { data: inv } = await supabase.from("invoices").select("tenant_id, month, tenants(full_name)").eq("id", v.invoice_id).single();
  if (inv) {
    const name = (inv.tenants as unknown as { full_name: string } | null)?.full_name ?? "A tenant";
    const what = `${formatINR(v.amount)} ${v.method === "cash" ? "in cash" : "by UPI"} for ${monthLabel(inv.month)}`;
    const owed = Number(left) > 0 ? ` ${formatINR(Number(left))} is still due.` : "";
    const ref = v.reference ? ` Reference: ${v.reference}.` : "";
    await Promise.all([
      notifyTenant(inv.tenant_id, { kind: "payment", title: "Payment received", body: `We received ${what}.${owed}`, link: "/tenant/rent" }),
      notifyOwner(session.pgId, {
        kind: "payment",
        title: `${name} paid ${what}`,
        body: `Recorded by ${session.fullName}.${ref}${owed}`,
        link: "/owner/accounts",
      }),
    ]);
  }
  refreshTenantScreens();
  revalidatePath("/tenant", "layout");
  return { ok: true };
}

/** The tenant handed over their deposit after moving in. */
export async function markDepositReceived(_: TenantActionState, formData: FormData): Promise<TenantActionState> {
  const session = await requireRole("manager", "owner");
  const tenantId = String(formData.get("tenant_id") ?? "");
  if (!z.uuid().safeParse(tenantId).success) return { error: "Unknown tenant" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tenants")
    .update({ deposit_status: "held" })
    .eq("id", tenantId)
    .eq("status", "active")
    .neq("deposit_status", "held")
    .select("full_name, deposit_amount");
  if (error) return { error: error.message };
  if (data?.length) {
    await notifyOwner(session.pgId, {
      kind: "deposit",
      title: `${data[0].full_name} paid the ${formatINR(data[0].deposit_amount)} deposit`,
      body: `Recorded by ${session.fullName}.`,
      link: "/manager/tenants",
    });
  }
  refreshTenantScreens();
  return { ok: true };
}

// ---------------------------------------------------------------- check-out and settlement

const CheckOutSchema = z.object({ tenant_id: z.uuid(), date: z.iso.date("Pick the check-out date") });

export async function checkOut(_: TenantActionState, formData: FormData): Promise<TenantActionState> {
  await requireRole("manager", "owner");
  const parsed = CheckOutSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.date > todayIST()) return { error: "The check-out date can't be in the future" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("check_out", { p_tenant: parsed.data.tenant_id, p_date: parsed.data.date });
  if (error) return { error: dbMessage(error.message) };
  refreshTenantScreens();
  return { ok: true };
}

export async function finaliseSettlement(_: TenantActionState, formData: FormData): Promise<TenantActionState> {
  await requireRole("manager", "owner");
  const tenantId = String(formData.get("tenant_id") ?? "");
  if (!z.uuid().safeParse(tenantId).success) return { error: "Unknown tenant" };

  const labels = formData.getAll("other_label").map((l) => String(l).trim().slice(0, 80));
  const amounts = formData.getAll("other_amount").map((a) => String(a).trim());
  const other: Deduction[] = [];
  for (let i = 0; i < labels.length; i++) {
    if (!labels[i] && !amounts[i]) continue;
    const amount = Number(amounts[i]);
    if (!labels[i]) return { error: "Give every deduction a short description" };
    if (!Number.isFinite(amount) || amount <= 0) return { error: `Enter an amount for "${labels[i]}"` };
    other.push({ label: labels[i], amount: Math.round(amount * 100) / 100 });
  }

  const view = await loadSettlement(tenantId);
  if (!view?.row) return { error: "This tenant has not been checked out yet" };
  if (view.row.status !== "pending") return { error: "This settlement is already finalised" };
  if (!view.finalReadingIn && formData.get("without_reading") !== "on") {
    return { error: "The final meter reading isn't in yet. Enter it first, or tick the box to settle without it." };
  }

  const calc = computeSettlement({
    deposit: view.row.deposit,
    maintenanceFee: view.row.maintenance_fee,
    monthlyRent: view.row.monthly_rent,
    noticeDaysRequired: view.row.notice_days_required,
    noticeDaysGiven: view.row.notice_days_given,
    waiveShortNotice: formData.get("waive") === "on",
    unpaidDues: view.live.unpaidDues,
    unbilledElectricity: view.live.unbilledElectricity,
    rentCredit: view.live.rentCredit,
    otherDeductions: other,
  });

  const supabase = await createClient();
  const { error } = await supabase.rpc("finalise_settlement", {
    p_tenant: tenantId,
    p_short_notice_amount: calc.shortNoticeAmount,
    p_waived: calc.shortNoticeWaived,
    p_unpaid_dues: calc.unpaidDues,
    p_unbilled_electricity: calc.unbilledElectricity,
    p_rent_credit: calc.rentCredit,
    p_other: other,
    p_refund: calc.refund,
  });
  if (error) return { error: dbMessage(error.message) };

  await notifyTenant(tenantId, {
    kind: "deposit",
    title: "Your deposit settlement is ready",
    body:
      calc.refund < 0
        ? `After deductions you owe ${formatINR(calc.tenantOwes)}. Open the app to see how it was worked out.`
        : `Your refund is ${formatINR(calc.refund)}. Open the app to see how it was worked out.`,
    link: "/tenant/move-out",
  });
  refreshTenantScreens();
  return { ok: true };
}

const RefundSchema = z.object({ tenant_id: z.uuid(), refund_ref: z.string().trim().max(80) });

/** Mark the refund as paid to the tenant (or, if they owed money, as collected). */
export async function markRefunded(_: TenantActionState, formData: FormData): Promise<TenantActionState> {
  await requireRole("manager", "owner");
  const parsed = RefundSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("deposit_settlements")
    .update({ status: "refunded", refunded_at: new Date().toISOString(), refund_ref: parsed.data.refund_ref || null })
    .eq("tenant_id", parsed.data.tenant_id)
    .eq("status", "finalised")
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Finalise the settlement first" };
  await supabase.from("tenants").update({ deposit_status: "refunded" }).eq("id", parsed.data.tenant_id);
  await notifyTenant(parsed.data.tenant_id, {
    kind: "deposit",
    title: "Your deposit has been settled",
    body: parsed.data.refund_ref ? `Reference: ${parsed.data.refund_ref}.` : "Open the app for the details.",
    link: "/tenant/move-out",
  });
  refreshTenantScreens();
  return { ok: true };
}

// ---------------------------------------------------------------- documents

/** Short-lived link to a tenant document, for staff only. */
export async function documentUrl(documentId: string) {
  const session = await requireRole("manager", "owner");
  const supabase = await createClient();
  const { data: doc } = await supabase.from("tenant_documents").select("storage_path").eq("id", documentId).maybeSingle();
  if (!doc || !isPgPath(doc.storage_path, session.pgId)) return null;
  const { data } = await createAdminClient().storage.from("tenant-docs").createSignedUrl(doc.storage_path, 300);
  return data?.signedUrl ?? null;
}
