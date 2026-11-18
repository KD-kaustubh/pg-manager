"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, SHARINGS } from "@/lib/constants";

export type SettingsState = { ok?: boolean; error?: string };

function refresh() {
  revalidatePath("/", "layout");
}

const Details = z.object({
  name: z.string().trim().min(2, "Enter the PG's name").max(80),
  address: z.string().trim().max(200),
  city: z.string().trim().max(60),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\- ]{10,15}$/, "Enter a valid phone number")
    .or(z.literal("")),
});

export async function saveDetails(_: SettingsState, formData: FormData): Promise<SettingsState> {
  const session = await requireRole("owner");
  const parsed = Details.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("pgs")
    .update({ name: v.name, address: v.address || null, city: v.city || null, phone: v.phone || null })
    .eq("id", session.pgId);
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}

const Rules = z
  .object({
    deposit_amount: z.coerce.number().min(0, "Deposit cannot be negative").max(500000),
    maintenance_fee: z.coerce.number().min(0, "Maintenance charge cannot be negative"),
    notice_days: z.coerce.number().int("Notice period must be whole days").min(0).max(90, "Notice period can be at most 90 days"),
    due_day: z.coerce.number().int().min(1, "Due day must be between 1 and 28").max(28, "Due day must be between 1 and 28"),
    token_amount: z.coerce.number().min(0).max(100000),
  })
  .refine((v) => v.maintenance_fee <= v.deposit_amount, {
    message: "The maintenance charge can't be more than the deposit",
  });

export async function saveRules(_: SettingsState, formData: FormData): Promise<SettingsState> {
  const session = await requireRole("owner");
  const parsed = Rules.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const supabase = await createClient();
  const { error } = await supabase.from("pgs").update(parsed.data).eq("id", session.pgId);
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}

export async function saveRates(_: SettingsState, formData: FormData): Promise<SettingsState> {
  const session = await requireRole("owner");
  const rows: { pg_id: string; sharing: number; ac: boolean; monthly_rent: number }[] = [];
  for (const sharing of SHARINGS) {
    for (const ac of [false, true]) {
      const raw = String(formData.get(`rate_${sharing}_${ac ? "ac" : "non"}`) ?? "").trim();
      const value = Number(raw);
      if (raw === "" || !Number.isFinite(value) || value < 0 || value > 200000) {
        return { error: `Enter a valid price for ${sharing}-sharing ${ac ? "AC" : "non-AC"}` };
      }
      rows.push({ pg_id: session.pgId, sharing, ac, monthly_rent: Math.round(value) });
    }
  }
  const supabase = await createClient();
  const { error } = await supabase.from("rate_card").upsert(rows, { onConflict: "pg_id,sharing,ac" });
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}

const Listing = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "The link name needs at least 3 characters")
    .max(60)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use small letters, numbers and dashes only, e.g. sunrise-pg-velachery"),
  gender: z.enum(["men", "women", "coed"]),
  description: z.string().trim().max(600),
});

export async function saveListing(_: SettingsState, formData: FormData): Promise<SettingsState> {
  const session = await requireRole("owner");
  const parsed = Listing.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  const amenities = [
    ...new Set(
      formData
        .getAll("amenities")
        .map((a) => String(a).trim().slice(0, 40))
        .filter(Boolean),
    ),
  ].slice(0, 20);

  const supabase = await createClient();
  const { error } = await supabase
    .from("pgs")
    .update({
      slug: v.slug,
      gender: v.gender,
      description: v.description || null,
      amenities,
      listing_enabled: formData.get("listing_enabled") === "on",
    })
    .eq("id", session.pgId);
  if (error) {
    return { error: /duplicate key|pgs_slug_key/.test(error.message) ? "Another PG already uses this link name" : error.message };
  }
  refresh();
  return { ok: true };
}

export async function addPhoto(_: SettingsState, formData: FormData): Promise<SettingsState> {
  const session = await requireRole("owner");
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo" };
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return { error: "Photos must be JPG, PNG or WebP" };
  if (file.size > MAX_PHOTO_BYTES) return { error: "Photos can be up to 4 MB" };

  const supabase = await createClient();
  const { data: pg } = await supabase.from("pgs").select("photos").eq("id", session.pgId).single();
  const photos: string[] = pg?.photos ?? [];
  if (photos.length >= MAX_PHOTOS) return { error: `You can add up to ${MAX_PHOTOS} photos` };

  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${session.pgId}/${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await createAdminClient().storage.from("pg-photos").upload(path, file, { contentType: file.type });
  if (upErr) return { error: upErr.message };

  const { error } = await supabase.from("pgs").update({ photos: [...photos, path] }).eq("id", session.pgId);
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}

export async function removePhoto(path: string): Promise<SettingsState> {
  const session = await requireRole("owner");
  // only this PG's own photos
  if (!path.startsWith(`${session.pgId}/`)) return { error: "Unknown photo" };
  const supabase = await createClient();
  const { data: pg } = await supabase.from("pgs").select("photos").eq("id", session.pgId).single();
  const photos: string[] = pg?.photos ?? [];
  if (!photos.includes(path)) return { error: "Unknown photo" };

  const { error } = await supabase.from("pgs").update({ photos: photos.filter((p) => p !== path) }).eq("id", session.pgId);
  if (error) return { error: error.message };
  await createAdminClient().storage.from("pg-photos").remove([path]);
  refresh();
  return { ok: true };
}
