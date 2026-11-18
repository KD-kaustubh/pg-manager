"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayIST } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { notifyStaff } from "@/lib/notify";

export type NoticeState = { ok?: boolean; error?: string };

const Schema = z.object({ last_day: z.iso.date("Pick your last day") });

export async function giveNotice(_: NoticeState, formData: FormData): Promise<NoticeState> {
  const session = await requireRole("tenant");
  const parsed = Schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.last_day < todayIST()) return { error: "Your last day can't be in the past" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("give_notice", { p_last_day: parsed.data.last_day });
  if (error) return { error: error.message };

  await notifyStaff(session.pgId, {
    kind: "notice",
    title: `${session.fullName} is moving out`,
    body: `Their last day is ${formatDate(parsed.data.last_day)}. The bed will be free after that.`,
    link: "/manager/tenants",
  });
  revalidatePath("/tenant", "layout");
  return { ok: true };
}

export async function cancelNotice(): Promise<NoticeState> {
  const session = await requireRole("tenant");
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_notice");
  if (error) return { error: error.message };

  await notifyStaff(session.pgId, {
    kind: "notice",
    title: `${session.fullName} is staying`,
    body: "They cancelled their move-out notice.",
    link: "/manager/tenants",
  });
  revalidatePath("/tenant", "layout");
  return { ok: true };
}
