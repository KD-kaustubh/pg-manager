import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import type { Gender } from "@/lib/constants";

export type PgSettings = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  slug: string | null;
  listing_enabled: boolean;
  gender: Gender;
  description: string | null;
  amenities: string[];
  photos: string[];
  deposit_amount: number;
  maintenance_fee: number;
  notice_days: number;
  due_day: number;
  token_amount: number;
};

/** The signed-in user's PG and its settings (RLS limits this to their own PG). */
export const getPg = cache(async (): Promise<PgSettings> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pgs")
    .select(
      "id, name, address, city, phone, slug, listing_enabled, gender, description, amenities, photos, deposit_amount, maintenance_fee, notice_days, due_day, token_amount",
    )
    .single();
  if (error || !data) throw new Error("PG not found");
  return {
    ...data,
    deposit_amount: Number(data.deposit_amount),
    maintenance_fee: Number(data.maintenance_fee),
    token_amount: Number(data.token_amount),
  } as PgSettings;
});

export type RateMap = Record<string, number>; // key: `${sharing}-${ac ? "ac" : "non"}`
export const rateKey = (sharing: number, ac: boolean) => `${sharing}-${ac ? "ac" : "non"}`;

/** Price list for the PG. Every PG starts with the default list (added by the database). */
export const getRates = cache(async (): Promise<RateMap> => {
  const supabase = await createClient();
  const { data } = await supabase.from("rate_card").select("sharing, ac, monthly_rent");
  const map: RateMap = {};
  for (const r of data ?? []) map[rateKey(r.sharing, r.ac)] = Number(r.monthly_rent);
  return map;
});

export function photoUrl(path: string) {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/pg-photos/${path}`;
}

/** Public address of this site, for share links. */
export async function siteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}
