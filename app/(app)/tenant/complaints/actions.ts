"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMyTenant } from "@/lib/tenant";
import { COMPLAINT_CATEGORIES } from "@/lib/constants";
import { notifyStaff } from "@/lib/notify";

const Schema = z.object({
  category: z.enum(COMPLAINT_CATEGORIES),
  description: z.string().trim().min(3, "Please describe the problem").max(2000),
});

export type FormState = { ok?: boolean; error?: string };

export async function raiseComplaint(_: FormState, formData: FormData): Promise<FormState> {
  const session = await requireRole("tenant");
  const parsed = Schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const tenant = await getMyTenant(session.userId);
  if (!tenant) return { error: "Your tenant record was not found. Please contact the manager." };
  if (tenant.status !== "active") return { error: "You have moved out, so you can't raise new complaints." };

  const supabase = await createClient();
  const { error } = await supabase.from("complaints").insert({
    pg_id: session.pgId,
    tenant_id: tenant.id,
    room_id: tenant.room?.id ?? null,
    category: parsed.data.category,
    description: parsed.data.description,
  });
  if (error) return { error: error.message };

  await notifyStaff(session.pgId, {
    kind: "complaint",
    title: `New complaint: ${parsed.data.category}${tenant.room ? ` (room ${tenant.room.number})` : ""}`,
    body: `${tenant.full_name}: ${parsed.data.description.slice(0, 300)}`,
    link: "/manager/complaints",
  });
  revalidatePath("/tenant/complaints");
  return { ok: true };
}
