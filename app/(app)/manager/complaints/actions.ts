"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { notifyTenant } from "@/lib/notify";

const Schema = z.object({ id: z.uuid(), status: z.enum(["open", "in_progress", "resolved"]) });

const UPDATE: Record<z.infer<typeof Schema>["status"], { title: string; body: string }> = {
  in_progress: { title: "We're working on your complaint", body: "Someone is looking into it." },
  resolved: { title: "Your complaint is resolved", body: "If it isn't fixed, raise it again and tell us." },
  open: { title: "Your complaint was reopened", body: "We're taking another look." },
};

export async function setComplaintStatus(formData: FormData) {
  await requireRole("manager", "owner");
  const parsed = Schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const supabase = await createClient();
  const { data } = await supabase
    .from("complaints")
    .update({ status: parsed.data.status })
    .eq("id", parsed.data.id)
    .select("tenant_id, category")
    .maybeSingle();
  if (data) {
    const msg = UPDATE[parsed.data.status];
    await notifyTenant(data.tenant_id, {
      kind: "complaint",
      title: `${msg.title} (${data.category})`,
      body: msg.body,
      link: "/tenant/complaints",
    });
  }
  revalidatePath("/manager/complaints");
}
