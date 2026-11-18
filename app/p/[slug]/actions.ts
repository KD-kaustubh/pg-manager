"use server";

import crypto from "node:crypto";
import { headers } from "next/headers";
import { z } from "zod";
import { env } from "@/lib/env";
import { getListing } from "@/lib/listing";
import { razorpay } from "@/lib/razorpay";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIST, toPaise } from "@/lib/billing";
import { roomTypeLabel } from "@/lib/constants";
import { notifyStaff } from "@/lib/notify";

// These actions are called by visitors who are not signed in, so everything is
// validated here and written with the service role. Nothing private is returned.

const MAX_PER_PHONE_PER_DAY = 3;
const MAX_PER_VISITOR_PER_DAY = 5;
const MAX_PER_PG_PER_DAY = 40;

/** A keyed hash of the visitor's IP address: enough to count requests, without storing the address. */
// shortcut: trusts the first x-forwarded-for entry (set by Vercel); behind a proxy that passes client values through,
// read the trusted proxy's address instead, or one person can use up the per-PG daily limit
async function visitorKey() {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
  return crypto.createHmac("sha256", env.serviceRoleKey()).update(ip).digest("hex").slice(0, 32);
}

const Base = z.object({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  type: z.string().regex(/^[1-5]-(ac|non)$/, "Choose a room type"),
  name: z.string().trim().min(2, "Enter your name").max(100),
  phone: z
    .string()
    .trim()
    .transform((p) => p.replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^(\+91)?[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"))
    .transform((p) => p.slice(-10)), // one number, one form: "+91 98400..." and "98400..." count together
  email: z.email("Enter a valid email").trim().toLowerCase().or(z.literal("")),
  move_in_date: z.iso.date("Pick a move-in date").or(z.literal("")),
  visit_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .or(z.literal("")),
  message: z.string().trim().max(500),
  website: z.string().max(0), // honeypot: people never see this field, bots fill it in
});

async function prepare(formData: FormData) {
  const parsed = Base.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    // a filled honeypot gets a calm, generic answer
    return { error: first.path[0] === "website" ? "Could not send your request." : first.message } as const;
  }
  const v = parsed.data;
  const today = todayIST();
  if (v.move_in_date && v.move_in_date < today) return { error: "The move-in date can't be in the past" } as const;
  if (v.visit_at && v.visit_at.slice(0, 10) < today) return { error: "The visit time can't be in the past" } as const;

  const listing = await getListing(v.slug);
  if (!listing) return { error: "This page is no longer available." } as const;
  const [sharing, acKey] = v.type.split("-");
  const type = listing.types.find((t) => t.sharing === Number(sharing) && t.ac === (acKey === "ac"));
  if (!type) return { error: "Choose a room type" } as const;

  // shortcut: count-then-insert is not atomic, so a burst can pass a limit by a few; fine for a lead form
  const admin = createAdminClient();
  const clientKey = await visitorKey();
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const recent = () => admin.from("bookings").select("id", { count: "exact", head: true }).gte("created_at", since);
  const [byPhone, byVisitor, byPg] = await Promise.all([
    recent().eq("phone", v.phone),
    recent().eq("client_key", clientKey),
    recent().eq("pg_id", listing.id),
  ]);
  if ((byPhone.count ?? 0) >= MAX_PER_PHONE_PER_DAY || (byVisitor.count ?? 0) >= MAX_PER_VISITOR_PER_DAY) {
    return { error: "We already have your requests from today. The manager will call you." } as const;
  }
  if ((byPg.count ?? 0) >= MAX_PER_PG_PER_DAY) {
    return { error: "We're getting a lot of requests today. Please call us instead." } as const;
  }
  return { v, listing, type, admin, clientKey } as const;
}

export type VisitState = { ok?: boolean; error?: string };

export async function requestVisit(_: VisitState, formData: FormData): Promise<VisitState> {
  const p = await prepare(formData);
  if ("error" in p) return { error: p.error };
  const { v, listing, type, admin, clientKey } = p;

  const { error } = await admin.from("bookings").insert({
    client_key: clientKey,
    pg_id: listing.id,
    sharing: type.sharing,
    ac: type.ac,
    name: v.name,
    phone: v.phone,
    email: v.email || null,
    move_in_date: v.move_in_date || null,
    visit_at: v.visit_at ? `${v.visit_at}:00+05:30` : null, // the form is filled in Indian time
    message: v.message || null,
  });
  if (error) return { error: "Could not send your request. Please call us instead." };

  await notifyStaff(listing.id, {
    kind: "booking",
    title: `${v.name} wants to visit (${roomTypeLabel(type.sharing, type.ac)})`,
    body: `Phone ${v.phone}.${v.message ? ` "${v.message}"` : ""}`,
    link: "/manager/bookings",
  });
  return { ok: true };
}

export type TokenStart =
  | { error: string }
  | { orderId: string; amount: number; currency: "INR"; keyId: string; pgName: string; prefill: { name: string; email: string; contact: string } };

/** Create a booking and a Razorpay order for the token advance that holds a bed. */
export async function startToken(formData: FormData): Promise<TokenStart> {
  const p = await prepare(formData);
  if ("error" in p) return { error: p.error ?? "Could not start the booking." };
  const { v, listing, type, admin, clientKey } = p;

  if (!env.razorpayConfigured()) return { error: "Online payment isn't set up yet. Send a visit request and we'll call you." };
  if (!v.move_in_date) return { error: "Pick a move-in date so we know how long to hold the bed" };
  const amount = toPaise(listing.token_amount);
  if (amount < 100) return { error: "This PG doesn't take a token online. Send a visit request instead." };

  const { data: bedId } = await admin.rpc("free_bed_of_type", { p_pg: listing.id, p_sharing: type.sharing, p_ac: type.ac });
  if (!bedId) return { error: "The last bed of this type was just taken. Pick another room type or send a visit request." };

  const { data: booking, error } = await admin
    .from("bookings")
    .insert({
      client_key: clientKey,
      pg_id: listing.id,
      sharing: type.sharing,
      ac: type.ac,
      bed_id: bedId as string,
      name: v.name,
      phone: v.phone,
      email: v.email || null,
      move_in_date: v.move_in_date,
      message: v.message || null,
      token_amount: listing.token_amount,
    })
    .select("id")
    .single();
  if (error || !booking) return { error: "Could not start the booking. Please try again." };

  try {
    const order = await razorpay().orders.create({
      amount,
      currency: "INR",
      receipt: `tok_${booking.id.slice(0, 8)}_${Date.now().toString(36)}`,
      notes: { booking_id: booking.id, pg: listing.name },
    });
    const { error: payErr } = await admin
      .from("payments")
      .insert({ booking_id: booking.id, razorpay_order_id: order.id, amount: amount / 100, status: "created" });
    if (payErr) throw new Error(payErr.message);
    return {
      orderId: order.id,
      amount,
      currency: "INR",
      keyId: env.razorpayKeyId(),
      pgName: listing.name,
      prefill: { name: v.name, email: v.email, contact: v.phone },
    };
  } catch {
    // the request still reaches the manager as an ordinary lead
    return { error: "Could not start the payment. Your details were sent to the manager, who will call you." };
  }
}
