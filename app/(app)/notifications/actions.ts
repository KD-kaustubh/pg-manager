"use server";

import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function markAllRead() {
  const session = await getSession();
  if (!session) return;
  const supabase = await createClient();
  // RLS limits this to the signed-in user's own notifications
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
}
