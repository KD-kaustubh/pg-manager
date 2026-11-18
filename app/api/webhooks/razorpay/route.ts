import { NextResponse } from "next/server";
import { markOrderPaid, verifyWebhookSignature } from "@/lib/razorpay";

// Razorpay calls this when a payment is captured, which covers tenants who
// close the tab before the checkout callback reaches /api/payments/verify.
export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";
  if (!process.env.RAZORPAY_WEBHOOK_SECRET || !verifyWebhookSignature(raw, signature)) {
    return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  }

  const event = JSON.parse(raw) as {
    event: string;
    payload?: { payment?: { entity?: { id: string; order_id: string; amount: number } } };
  };

  if (event.event === "payment.captured" || event.event === "order.paid") {
    const p = event.payload?.payment?.entity;
    if (p?.order_id) await markOrderPaid(p.order_id, p.id, p.amount);
  }
  // Always 200 for events we accept so Razorpay does not keep retrying.
  return NextResponse.json({ ok: true });
}
