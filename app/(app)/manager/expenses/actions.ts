"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { isPgPath } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/constants";
import { todayIST } from "@/lib/billing";

export type ExpenseState = { ok?: boolean; error?: string };

const Schema = z.object({
  spent_on: z.iso.date("Pick the date"),
  category: z.enum(Object.keys(EXPENSE_CATEGORIES) as [ExpenseCategory, ...ExpenseCategory[]], "Choose a category"),
  amount: z.coerce.number().positive("Enter the amount").max(10_000_000, "That amount looks too large"),
  paid_to: z.string().trim().max(100),
  note: z.string().trim().max(300),
});

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

export async function addExpense(_: ExpenseState, formData: FormData): Promise<ExpenseState> {
  const session = await requireRole("manager", "owner");
  const parsed = Schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  if (v.spent_on > todayIST()) return { error: "The date can't be in the future" };

  let receiptPath: string | null = null;
  const file = formData.get("receipt");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_RECEIPT_BYTES) return { error: "The receipt is larger than 5 MB" };
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.type)) return { error: "The receipt must be a photo or a PDF" };
    const ext = file.type === "application/pdf" ? "pdf" : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    receiptPath = `${session.pgId}/${v.spent_on.slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await createAdminClient().storage.from("expense-receipts").upload(receiptPath, file, { contentType: file.type });
    if (upErr) return { error: upErr.message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("expenses").insert({
    pg_id: session.pgId,
    spent_on: v.spent_on,
    category: v.category,
    amount: Math.round(v.amount * 100) / 100,
    paid_to: v.paid_to || null,
    note: v.note || null,
    receipt_path: receiptPath,
    created_by: session.userId,
  });
  if (error) return { error: error.message };

  revalidatePath("/manager/expenses");
  revalidatePath("/owner/accounts");
  return { ok: true };
}

export async function deleteExpense(formData: FormData) {
  await requireRole("manager", "owner");
  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return;
  const supabase = await createClient();
  // RLS keeps this inside the PG
  const { data } = await supabase.from("expenses").delete().eq("id", id).select("receipt_path").maybeSingle();
  if (data?.receipt_path) await createAdminClient().storage.from("expense-receipts").remove([data.receipt_path]);
  revalidatePath("/manager/expenses");
  revalidatePath("/owner/accounts");
}

/** Short-lived link to a receipt, for staff. */
export async function receiptUrl(id: string) {
  const session = await requireRole("manager", "owner");
  const supabase = await createClient();
  const { data } = await supabase.from("expenses").select("receipt_path").eq("id", id).maybeSingle();
  if (!data?.receipt_path || !isPgPath(data.receipt_path, session.pgId)) return null;
  const { data: signed } = await createAdminClient().storage.from("expense-receipts").createSignedUrl(data.receipt_path, 300);
  return signed?.signedUrl ?? null;
}
