"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { isPgPath } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { monthStart } from "@/lib/billing";
import { meterVisionConfigured, readMeterPhoto } from "@/lib/meter-vision";
import { checkUsage, type UsageFlag } from "@/lib/usage";

export type ReadingState = { ok?: boolean; error?: string; occupants?: number; unusual?: UsageFlag };

const ReadingSchema = z
  .object({
    room_id: z.uuid(),
    month: z.string().regex(/^\d{4}-\d{2}(-01)?$/),
    prev_reading: z.coerce.number().min(0, "Previous reading cannot be negative"),
    curr_reading: z.coerce.number().min(0),
    rate_per_unit: z.coerce.number().min(0, "Rate cannot be negative").max(100, "Rate looks too high"),
    photo_path: z.string().max(300).optional(),
  })
  .refine((v) => v.curr_reading >= v.prev_reading, {
    message: "Current reading can't be lower than the previous one",
  });

export async function saveReading(_: ReadingState, formData: FormData): Promise<ReadingState> {
  const session = await requireRole("manager", "owner");
  const parsed = ReadingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  // a photo path is only accepted if it is one we stored for this room
  const photo = v.photo_path && v.photo_path.startsWith(`${session.pgId}/${v.room_id}/`) ? v.photo_path : undefined;

  const supabase = await createClient();
  const { data: reading, error } = await supabase
    .from("meter_readings")
    .upsert(
      {
        room_id: v.room_id,
        month: monthStart(v.month),
        prev_reading: v.prev_reading,
        curr_reading: v.curr_reading,
        rate_per_unit: v.rate_per_unit,
        entered_by: session.userId,
        ...(photo ? { photo_path: photo } : {}),
      },
      { onConflict: "room_id,month" },
    )
    .select("id")
    .single();
  if (error || !reading) return { error: error?.message ?? "Could not save the reading" };

  const { data: occupants, error: splitError } = await supabase.rpc("split_electricity", { p_reading_id: reading.id });
  if (splitError) return { error: splitError.message };

  // compare this month with the room's history; a failure here must never lose the saved reading
  let unusual: UsageFlag | undefined;
  try {
    const { fresh } = await checkUsage(session.pgId, { roomId: v.room_id, month: monthStart(v.month) });
    unusual = fresh[0];
  } catch (e) {
    console.error("usage check failed", e);
  }

  revalidatePath("/manager/meter-readings");
  revalidatePath("/manager/tenants", "layout");
  revalidatePath("/manager/usage");
  return { ok: true, occupants: occupants as number, unusual };
}

export type GenerateState = { ok?: boolean; error?: string; created?: number };

export async function generateInvoices(_: GenerateState, formData: FormData): Promise<GenerateState> {
  await requireRole("manager", "owner");
  const month = String(formData.get("month") ?? "");
  if (!/^\d{4}-\d{2}/.test(month)) return { error: "Pick a month" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generate_monthly_invoices", { p_month: monthStart(month) });
  if (error) return { error: error.message };

  revalidatePath("/manager/meter-readings");
  revalidatePath("/owner/accounts");
  return { ok: true, created: data as number };
}

// ---------------------------------------------------------------- reading from a photo

export type PhotoResult = {
  error?: string;
  /** Where the photo was stored; sent back with the reading so it is kept as proof. */
  photoPath?: string;
  reading?: number | null;
  confidence?: "high" | "medium" | "low";
  note?: string;
};

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
const MAX_METER_PHOTO_BYTES = 4 * 1024 * 1024;

/** Store a meter photo and, if AI reading is set up, read the kWh figure from it. */
export async function readPhoto(formData: FormData): Promise<PhotoResult> {
  const session = await requireRole("manager", "owner");
  const roomId = String(formData.get("room_id") ?? "");
  const month = String(formData.get("month") ?? "");
  const file = formData.get("photo");
  if (!z.uuid().safeParse(roomId).success || !/^\d{4}-\d{2}/.test(month)) return { error: "Unknown room" };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo" };
  const type = PHOTO_TYPES.find((t) => t === file.type);
  if (!type) return { error: "The photo must be a JPG, PNG or WebP" };
  if (file.size > MAX_METER_PHOTO_BYTES) return { error: "The photo is too large (4 MB at most)" };

  // RLS: the room must belong to this PG
  const supabase = await createClient();
  const { data: room } = await supabase.from("rooms").select("id").eq("id", roomId).maybeSingle();
  if (!room) return { error: "Unknown room" };

  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const photoPath = `${session.pgId}/${roomId}/${monthStart(month).slice(0, 7)}-${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await createAdminClient().storage.from("meter-photos").upload(photoPath, bytes, { contentType: type });
  if (upErr) return { error: upErr.message };

  if (!meterVisionConfigured()) {
    return { photoPath, note: "Photo attached. Reading it automatically isn't set up yet, so type the number." };
  }

  // tries each AI service that has a key; never throws, so the manager never sees an error page
  const result = await readMeterPhoto(bytes, type);
  if (!result.readable || result.reading === null) {
    return { photoPath, reading: null, note: result.note || "Couldn't read the meter in this photo. Type the number." };
  }
  return { photoPath, reading: result.reading, confidence: result.confidence, note: result.note };
}

/** Short-lived link to a reading's meter photo, for staff. */
export async function meterPhotoUrl(roomId: string, month: string) {
  const session = await requireRole("manager", "owner");
  const supabase = await createClient();
  const { data } = await supabase.from("meter_readings").select("photo_path").eq("room_id", roomId).eq("month", month).maybeSingle();
  if (!data?.photo_path || !isPgPath(data.photo_path, session.pgId)) return null;
  const { data: signed } = await createAdminClient().storage.from("meter-photos").createSignedUrl(data.photo_path, 300);
  return signed?.signedUrl ?? null;
}
