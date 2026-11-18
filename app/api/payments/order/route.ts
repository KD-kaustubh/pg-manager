import { NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { razorpay } from "@/lib/razorpay";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { toPaise } from "@/lib/billing";
import { getMyTenant } from "@/lib/tenant";

const Body = z.object({ invoiceId: z.uuid() });

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.role !== "tenant") {
    return NextResponse.json({ error: "Only tenants can pay rent" }, { status: 403 });
  }
  if (!env.razorpayConfigured()) {
    return NextResponse.json(
      { error: "Online payments are not set up yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to .env.local." },
      { status: 503 },
    );
  }

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  // RLS limits this to the tenant's own invoices.
  // Someone who has moved out can still pay what they owe.
  const supabase = await createClient();
  const mine = await getMyTenant(session.userId);
  const { data: tenant } = mine
    ? await supabase.from("tenants").select("id, full_name, email, phone").eq("id", mine.id).single()
    : { data: null };
  const { data: invoice } = await supabase
    .from("invoices")
    .select("id, tenant_id, month, total, status")
    .eq("id", parsed.data.invoiceId)
    .single();

  if (!tenant || !invoice || invoice.tenant_id !== tenant.id) {
    return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
  }
  if (invoice.status === "paid") {
    return NextResponse.json({ error: "This invoice is already paid" }, { status: 409 });
  }

  // charge only what is still owed: part payments in cash or UPI may already be recorded
  const { data: outstanding } = await supabase.rpc("invoice_outstanding", { p_invoice: invoice.id });
  const amount = toPaise(Number(outstanding ?? invoice.total));
  if (amount < 100) return NextResponse.json({ error: "Amount is too small to pay online" }, { status: 400 });

  const order = await razorpay().orders.create({
    amount,
    currency: "INR",
    receipt: `inv_${invoice.id.slice(0, 8)}_${Date.now().toString(36)}`,
    notes: { invoice_id: invoice.id, month: invoice.month, pg: session.pgName },
  });

  const { error } = await createAdminClient().from("payments").insert({
    invoice_id: invoice.id,
    razorpay_order_id: order.id,
    amount: amount / 100,
    status: "created",
  });
  if (error) {
    console.error("payments/order: could not save the order", error);
    return NextResponse.json({ error: "Could not start the payment. Try again." }, { status: 500 });
  }

  return NextResponse.json({
    orderId: order.id,
    amount,
    currency: "INR",
    keyId: env.razorpayKeyId(),
    pgName: session.pgName,
    prefill: { name: tenant.full_name, email: tenant.email ?? "", contact: tenant.phone ?? "" },
  });
}
