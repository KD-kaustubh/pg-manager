"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { notifyTenants } from "@/lib/notify";

export type NoticeBoardState = { ok?: boolean; error?: string; told?: number };

const Schema = z.object({
  title: z.string().trim().min(2, "Give the notice a title").max(120),
  body: z.string().trim().max(2000),
  days: z.enum(["", "1", "3", "7", "30"]),
});

export async function postNotice(_: NoticeBoardState, formData: FormData): Promise<NoticeBoardState> {
  const session = await requireRole("manager", "owner");
  const parsed = Schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("announcements").insert({
    pg_id: session.pgId,
    title: v.title,
    body: v.body,
    pinned: formData.get("pinned") === "on",
    expires_at: v.days ? new Date(Date.now() + Number(v.days) * 86_400_000).toISOString() : null,
    created_by: session.userId,
  });
  if (error) return { error: error.message };

  const told = await notifyTenants(session.pgId, { kind: "notice", title: v.title, body: v.body || "New notice from your PG.", link: "/notices" });
  revalidatePath("/", "layout");
  return { ok: true, told };
}

export async function setPinned(formData: FormData) {
  await requireRole("manager", "owner");
  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return;
  const supabase = await createClient();
  await supabase.from("announcements").update({ pinned: formData.get("pinned") === "true" }).eq("id", id);
  revalidatePath("/", "layout");
}

export async function deleteNotice(formData: FormData) {
  await requireRole("manager", "owner");
  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return;
  const supabase = await createClient();
  await supabase.from("announcements").delete().eq("id", id);
  revalidatePath("/", "layout");
}
