import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

type Room = { id: string; number: string; floor: number; sharing: number; ac: boolean };

export type TenantInfo = {
  id: string;
  full_name: string;
  status: "active" | "left";
  monthly_rent: number;
  deposit_amount: number;
  deposit_status: string;
  maintenance_fee: number;
  move_in: string;
  move_out: string | null;
  notice_given_on: string | null;
  last_day: string | null;
  /** Their bed while they are staying; null once they have left. */
  bed: { id: string; label: string } | null;
  /** Their room (kept after they leave). */
  room: Room | null;
};

/**
 * The signed-in tenant's record (RLS keeps it to their own rows).
 * Someone who has left can still sign in to see their bills and deposit refund.
 */
export const getMyTenant = cache(async (userId: string): Promise<TenantInfo | null> => {
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("tenants")
    .select(
      "id, full_name, status, monthly_rent, deposit_amount, deposit_status, maintenance_fee, move_in, move_out, notice_given_on, last_day, created_at, beds(id, label), rooms(id, number, floor, sharing, ac)",
    )
    .eq("profile_id", userId)
    .order("created_at", { ascending: false });
  const data = rows?.find((r) => r.status === "active") ?? rows?.[0];
  if (!data) return null;

  const beds = data.beds as unknown as { id: string; label: string }[] | { id: string; label: string } | null;
  const bed = Array.isArray(beds) ? (beds[0] ?? null) : beds;
  return {
    id: data.id,
    full_name: data.full_name,
    status: data.status,
    monthly_rent: Number(data.monthly_rent),
    deposit_amount: Number(data.deposit_amount),
    deposit_status: data.deposit_status,
    maintenance_fee: Number(data.maintenance_fee),
    move_in: data.move_in,
    move_out: data.move_out,
    notice_given_on: data.notice_given_on,
    last_day: data.last_day,
    bed,
    room: (data.rooms as unknown as Room | null) ?? null,
  };
});
