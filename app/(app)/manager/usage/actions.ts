"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { checkUsage } from "@/lib/usage";

const Review = z.object({ id: z.uuid(), status: z.enum(["real", "expected", "open"]) });

/** Record whether a flagged month was a real problem. Confirmed problems stay out of future baselines. */
export async function reviewAlert(formData: FormData) {
  await requireRole("manager", "owner");
  const parsed = Review.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const supabase = await createClient();
  // row level security limits this to the caller's PG; the reviewer and time are stamped by the database
  await supabase.from("usage_alerts").update({ status: parsed.data.status }).eq("id", parsed.data.id);
  revalidatePath("/manager/usage");
}

export type RecheckState = { ok?: boolean; error?: string; flagged?: number };

/** Score every reading again, e.g. after correcting old readings. */
export async function recheckUsage(): Promise<RecheckState> {
  const session = await requireRole("manager", "owner");
  try {
    const { flagged } = await checkUsage(session.pgId);
    revalidatePath("/manager/usage");
    return { ok: true, flagged };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not check the readings" };
  }
}
