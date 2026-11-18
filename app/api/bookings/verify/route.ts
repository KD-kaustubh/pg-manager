import { NextResponse } from "next/server";
import { z } from "zod";
import { markOrderPaid, verifyCheckoutSignature } from "@/lib/razorpay";

const Body = z.object({
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
});

// Called from the public listing page after a visitor pays a token. There is no
// session to check: the Razorpay signature proves the payment is real.
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = parsed.data;

  if (!process.env.RAZORPAY_KEY_SECRET || !verifyCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return NextResponse.json({ error: "Payment signature did not match" }, { status: 400 });
  }
  const ok = await markOrderPaid(razorpay_order_id, razorpay_payment_id);
  if (!ok) return NextResponse.json({ error: "Unknown order" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
