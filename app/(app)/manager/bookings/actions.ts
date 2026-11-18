"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const Schema = z.object({ id: z.uuid(), status: z.enum(["new", "contacted", "visited", "cancelled"]) });

/** Move a lead along. A paid token stays "token paid" until the person is added as a tenant or the booking is cancelled. */
export async function setBookingStatus(formData: FormData) {
  await requireRole("manager", "owner");
  const parsed = Schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const supabase = await createClient();
  // cancelling also lets go of any bed that was being held
  const patch = parsed.data.status === "cancelled" ? { status: "cancelled", held_until: null } : { status: parsed.data.status };
  await supabase.from("bookings").update(patch).eq("id", parsed.data.id).neq("status", "converted");
  revalidatePath("/manager/bookings");
  revalidatePath("/manager/tenants/new");
}
