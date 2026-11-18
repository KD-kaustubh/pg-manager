import "server-only";
import crypto from "node:crypto";
import Razorpay from "razorpay";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, formatINR, monthLabel, todayIST } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { roomTypeLabel } from "@/lib/constants";
import { notifyOwner, notifyStaff, notifyTenant } from "@/lib/notify";

let instance: Razorpay | null = null;
export function razorpay() {
  instance ??= new Razorpay({ key_id: env.razorpayKeyId(), key_secret: env.razorpayKeySecret() });
  return instance;
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** Checkout success handler signature: HMAC_SHA256(order_id|payment_id, key_secret). */
export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string) {
  const expected = crypto
    .createHmac("sha256", env.razorpayKeySecret())
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  return safeEqual(expected, signature);
}

/** Webhook signature: HMAC_SHA256(raw body, webhook secret). */
export function verifyWebhookSignature(rawBody: string, signature: string) {
  const expected = crypto.createHmac("sha256", env.razorpayWebhookSecret()).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}

/** How long a paid token holds a bed after the planned move-in date. */
const HOLD_GRACE_DAYS = 2;

/**
 * Marks a Razorpay order as paid: a rent bill, or a booking token that holds a bed.
 * Safe to call more than once (the checkout callback and the webhook both call it).
 * Returns false if the order is unknown or the amount does not match.
 */
export async function markOrderPaid(orderId: string, paymentId: string, amountPaise?: number) {
  const admin = createAdminClient();
  const { data: payment } = await admin
    .from("payments")
    .select("id, invoice_id, booking_id, amount, status")
    .eq("razorpay_order_id", orderId)
    .maybeSingle();
  if (!payment) return false;
  if (amountPaise !== undefined && Math.round(Number(payment.amount) * 100) !== amountPaise) return false;

  const paidAt = new Date().toISOString();
  // Only the call that flips the payment to "captured" goes on to notify people.
  const { data: flipped, error } = await admin
    .from("payments")
    .update({ status: "captured", razorpay_payment_id: paymentId, paid_at: paidAt })
    .eq("id", payment.id)
    .neq("status", "captured")
    .select("id");
  if (error) throw error;
  const first = Boolean(flipped?.length);

  if (payment.invoice_id) {
    // the bill turns paid only when everything captured covers its current total
    const { data: left, error: settleErr } = await admin.rpc("settle_invoice", { p_invoice: payment.invoice_id });
    if (settleErr) throw settleErr;
    if (first) {
      const { data: invoice } = await admin
        .from("invoices")
        .select("pg_id, tenant_id, month, tenants(full_name)")
        .eq("id", payment.invoice_id)
        .single();
      if (invoice) {
        const name = (invoice.tenants as unknown as { full_name: string } | null)?.full_name ?? "A tenant";
        const what = `${formatINR(payment.amount)} for ${monthLabel(invoice.month)}`;
        const owed = Number(left);
        const note = owed > 0 ? ` ${formatINR(owed)} is still owed on this bill.` : owed < 0 ? ` That is ${formatINR(-owed)} more than the bill; refund or adjust it.` : "";
        await Promise.all([
          notifyTenant(invoice.tenant_id, {
            kind: "payment",
            title: "Payment received",
            body: `We received ${what}. Payment ID ${paymentId}.${owed > 0 ? ` ${formatINR(owed)} is still due.` : ""}`,
            link: "/tenant/rent",
          }),
          notifyOwner(invoice.pg_id, { kind: "payment", title: `${name} paid ${what}`, body: `Paid online. Payment ID ${paymentId}.${note}`, link: "/owner/accounts" }),
        ]);
      }
    }
    return true;
  }

  if (payment.booking_id && first) {
    const { data: booking } = await admin
      .from("bookings")
      .select("id, pg_id, sharing, ac, bed_id, name, phone, move_in_date")
      .eq("id", payment.booking_id)
      .single();
    if (booking) {
      // hold the bed chosen at checkout, or the next free one of that type; done in one locked step
      const heldUntil = addDays(booking.move_in_date ?? todayIST(), HOLD_GRACE_DAYS);
      const { data: held, error: holdErr } = await admin.rpc("hold_bed", {
        p_booking: booking.id,
        p_amount: payment.amount,
        p_held_until: heldUntil,
      });
      if (holdErr) throw holdErr;
      const bedId = (held as string | null) ?? null;
      await notifyStaff(booking.pg_id, {
        kind: "booking",
        title: `${booking.name} paid a token for a ${roomTypeLabel(booking.sharing, booking.ac)} bed`,
        body: bedId
          ? `${formatINR(payment.amount)} received. A bed is held until ${formatDate(heldUntil)}. Phone ${booking.phone}.`
          : `${formatINR(payment.amount)} received, but no bed of that type is free right now. Call ${booking.phone}.`,
        link: "/manager/bookings",
      });
    }
  }
  return true;
}
