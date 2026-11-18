"use server";

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { isPgPath } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** Short-lived link to the meter photo behind one of the tenant's own room readings. */
export async function myMeterPhotoUrl(readingId: string) {
  const session = await requireRole("tenant");
  if (!z.uuid().safeParse(readingId).success) return null;
  // RLS only returns readings for the tenant's own room in the months they stayed
  const supabase = await createClient();
  const { data } = await supabase.from("meter_readings").select("photo_path").eq("id", readingId).maybeSingle();
  if (!data?.photo_path || !isPgPath(data.photo_path, session.pgId)) return null;
  const { data: signed } = await createAdminClient().storage.from("meter-photos").createSignedUrl(data.photo_path, 300);
  return signed?.signedUrl ?? null;
}
