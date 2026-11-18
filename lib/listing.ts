import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Gender } from "@/lib/constants";

export type ListingType = {
  sharing: number;
  ac: boolean;
  monthly_rent: number | null;
  total_beds: number;
  vacant_now: number;
  next_free: string | null;
};

export type Listing = {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  gender: Gender;
  description: string | null;
  amenities: string[];
  photos: string[];
  deposit_amount: number;
  maintenance_fee: number;
  notice_days: number;
  token_amount: number;
  types: ListingType[];
  menu: { day_of_week: number; breakfast: string; lunch: string; dinner: string }[];
};

/**
 * What a visitor may see about a PG. Comes from the public_listing database function,
 * which returns prices and bed counts only: no tenant names, phones or bills.
 */
export const getListing = cache(async (slug: string): Promise<Listing | null> => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null;
  const supabase = await createClient();
  const { data } = await supabase.rpc("public_listing", { p_slug: slug });
  if (!data) return null;
  const l = data as Listing;
  return {
    ...l,
    deposit_amount: Number(l.deposit_amount),
    maintenance_fee: Number(l.maintenance_fee),
    token_amount: Number(l.token_amount),
    types: (l.types ?? []).map((t) => ({ ...t, monthly_rent: t.monthly_rent === null ? null : Number(t.monthly_rent) })),
  };
});

