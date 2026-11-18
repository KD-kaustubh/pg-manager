"use server";

import { requireRole } from "@/lib/auth";
import { sendRentReminders } from "@/lib/reminders";

/** Remind everyone with an unpaid bill now (at most once a day each). */
export async function sendReminders(): Promise<{ sent?: number; error?: string }> {
  const session = await requireRole("owner");
  try {
    const { sent } = await sendRentReminders({ pgId: session.pgId, manual: true });
    return { sent };
  } catch {
    return { error: "Could not send reminders. Please try again." };
  }
}
