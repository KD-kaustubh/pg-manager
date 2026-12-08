"use server";

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { askAssistant, assistantConfigured } from "@/lib/assistant";
import { createClient } from "@/lib/supabase/server";

const Ask = z.object({
  question: z.string().trim().min(3, "Ask a question").max(500, "Keep the question under 500 characters"),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(4000) })).max(12),
});

export type AskResult = { text?: string; used?: string[]; remaining?: number; error?: string };

export async function ask(input: { question: string; history: { role: "user" | "assistant"; text: string }[] }): Promise<AskResult> {
  await requireRole("manager", "owner");
  const parsed = Ask.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!assistantConfigured()) return { error: "The assistant needs an AI key. Add an AI_PIPE token to the server's settings." };

  // counts the question against today's limit, or refuses
  const supabase = await createClient();
  const { data: remaining, error } = await supabase.rpc("use_assistant_quota");
  if (error) return { error: error.message };

  try {
    const answer = await askAssistant(parsed.data.question, parsed.data.history);
    return { text: answer.text, used: answer.used, remaining: remaining as number };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The assistant is unavailable right now." };
  }
}
