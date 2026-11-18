"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type MenuState = { ok?: boolean; error?: string };

export async function saveMenu(_: MenuState, formData: FormData): Promise<MenuState> {
  const session = await requireRole("manager", "owner");
  const clean = (v: FormDataEntryValue | null) => String(v ?? "").trim().slice(0, 200);
  const rows = Array.from({ length: 7 }, (_, d) => ({
    pg_id: session.pgId,
    day_of_week: d,
    breakfast: clean(formData.get(`breakfast_${d}`)),
    lunch: clean(formData.get(`lunch_${d}`)),
    dinner: clean(formData.get(`dinner_${d}`)),
  }));

  const supabase = await createClient();
  const { error } = await supabase.from("food_menu").upsert(rows, { onConflict: "pg_id,day_of_week" });
  if (error) return { error: error.message };
  revalidatePath("/menu");
  return { ok: true };
}
