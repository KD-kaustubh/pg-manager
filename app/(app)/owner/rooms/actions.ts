"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MAX_BEDS } from "@/lib/constants";

export type RoomState = { ok?: boolean; error?: string };


const LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const roomNumber = z
  .string()
  .trim()
  .min(1, "Enter a room number")
  .max(10, "Room number is too long")
  .regex(/^[A-Za-z0-9\- ]+$/, "Use letters, numbers and dashes only");
const floor = z.coerce.number().int("Floor must be a whole number").min(-2).max(50);

function refresh() {
  revalidatePath("/owner/rooms");
  revalidatePath("/owner/vacancies");
  revalidatePath("/manager/meter-readings");
  revalidatePath("/manager/tenants/new");
}

function friendly(message: string, number?: string) {
  if (/duplicate key|rooms_pg_id_number_key/.test(message)) return `Room ${number ?? ""} already exists`.replace("  ", " ");
  return message;
}

const AddRoom = z.object({
  number: roomNumber,
  floor,
  ac: z.enum(["ac", "non"]),
  beds: z.coerce.number().int().min(1, "A room needs at least one bed").max(MAX_BEDS, `Rooms go up to ${MAX_BEDS}-sharing`),
});

export async function addRoom(_: RoomState, formData: FormData): Promise<RoomState> {
  const session = await requireRole("owner");
  const parsed = AddRoom.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const supabase = await createClient();
  const { data: room, error } = await supabase
    .from("rooms")
    .insert({ pg_id: session.pgId, number: v.number, floor: v.floor, sharing: v.beds, ac: v.ac === "ac" })
    .select("id")
    .single();
  if (error || !room) return { error: friendly(error?.message ?? "Could not add the room", v.number) };

  const { error: bedError } = await supabase
    .from("beds")
    .insert(Array.from({ length: v.beds }, (_, i) => ({ room_id: room.id, label: LABELS[i] })));
  if (bedError) {
    await supabase.from("rooms").delete().eq("id", room.id);
    return { error: bedError.message };
  }

  refresh();
  return { ok: true };
}

const EditRoom = z.object({ room_id: z.uuid(), number: roomNumber, floor, ac: z.enum(["ac", "non"]) });

export async function editRoom(_: RoomState, formData: FormData): Promise<RoomState> {
  await requireRole("owner");
  const parsed = EditRoom.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.from("rooms").update({ number: v.number, floor: v.floor, ac: v.ac === "ac" }).eq("id", v.room_id);
  if (error) return { error: friendly(error.message, v.number) };
  refresh();
  return { ok: true };
}

export async function addBed(roomId: string): Promise<RoomState> {
  await requireRole("owner");
  if (!z.uuid().safeParse(roomId).success) return { error: "Unknown room" };

  const supabase = await createClient();
  const { data: beds } = await supabase.from("beds").select("label").eq("room_id", roomId);
  const used = new Set((beds ?? []).map((b) => b.label));
  if (used.size >= MAX_BEDS) return { error: `Rooms go up to ${MAX_BEDS}-sharing` };
  const label = [...LABELS].find((l) => !used.has(l));
  if (!label) return { error: "No bed labels left" };

  const { error } = await supabase.from("beds").insert({ room_id: roomId, label });
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}

export async function removeBed(bedId: string): Promise<RoomState> {
  await requireRole("owner");
  if (!z.uuid().safeParse(bedId).success) return { error: "Unknown bed" };

  const supabase = await createClient();
  const { data: bed } = await supabase.from("beds").select("id, room_id, tenant_id").eq("id", bedId).maybeSingle();
  if (!bed) return { error: "Bed not found" };
  if (bed.tenant_id) return { error: "Someone sleeps in this bed. Move them out first." };

  const { count } = await supabase.from("beds").select("id", { count: "exact", head: true }).eq("room_id", bed.room_id);
  if ((count ?? 0) <= 1) return { error: "This is the room's last bed. Delete the room instead." };

  // only delete if still empty, in case someone was just given this bed
  const { data: deleted, error } = await supabase.from("beds").delete().eq("id", bedId).is("tenant_id", null).select("id");
  if (error) return { error: error.message };
  if (!deleted?.length) return { error: "Someone was just given this bed." };
  refresh();
  return { ok: true };
}

export async function deleteRoom(roomId: string): Promise<RoomState> {
  await requireRole("owner");
  if (!z.uuid().safeParse(roomId).success) return { error: "Unknown room" };

  const supabase = await createClient();
  const [{ count: occupied }, { count: readings }] = await Promise.all([
    supabase.from("beds").select("id", { count: "exact", head: true }).eq("room_id", roomId).not("tenant_id", "is", null),
    supabase.from("meter_readings").select("id", { count: "exact", head: true }).eq("room_id", roomId),
  ]);
  if (occupied) return { error: "Move everyone out of this room before deleting it." };
  if (readings) return { error: "This room has electricity billing history, so it can't be deleted." };

  const { error } = await supabase.from("rooms").delete().eq("id", roomId);
  if (error) return { error: error.message };
  refresh();
  return { ok: true };
}
