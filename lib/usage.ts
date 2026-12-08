import "server-only";
import { scoreUsage, type UsageMonth } from "@/lib/anomaly";
import { monthLabel } from "@/lib/billing";
import { notifyStaff } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

type UsageRow = { room_id: string; month: string; units: number; occupant_days: number };
export type UsageFlag = { roomNumber: string; month: string; units: number; expectedUnits: number; score: number };

/**
 * Scores electricity readings against each room's own history and keeps usage_alerts in step:
 * a flagged month gets (or keeps) an alert, and an open alert whose reading no longer looks odd
 * is removed. Pass one room and month to check just that reading; omit it to recheck everything.
 * New alerts are sent to the owner and managers. Reads go through the caller's row level security;
 * only the alert writes use the service role.
 */
export async function checkUsage(pgId: string, only?: { roomId: string; month: string }) {
  const supabase = await createClient();
  // shortcut: loads every reading of the PG (one row per room per month); fine for years of data in one PG
  const [{ data: usage, error }, { data: alerts }, { data: rooms }] = await Promise.all([
    supabase.from("room_usage").select("room_id, month, units, occupant_days").order("month"),
    supabase.from("usage_alerts").select("room_id, month, status"),
    supabase.from("rooms").select("id, number"),
  ]);
  if (error) throw new Error(error.message);

  const status = new Map((alerts ?? []).map((a) => [`${a.room_id}|${a.month}`, a.status as string]));
  const roomNumber = new Map((rooms ?? []).map((r) => [r.id, r.number as string]));
  const byRoom = new Map<string, UsageMonth[]>();
  for (const u of (usage ?? []) as UsageRow[]) {
    const list = byRoom.get(u.room_id) ?? [];
    list.push({ month: u.month, units: Number(u.units), occupantDays: u.occupant_days, confirmed: status.get(`${u.room_id}|${u.month}`) === "real" });
    byRoom.set(u.room_id, list);
  }

  const upserts: { room_id: string; month: string; units: number; expected_units: number; score: number }[] = [];
  const clear: { room_id: string; month: string }[] = [];
  const fresh: UsageFlag[] = [];
  for (const [roomId, months] of byRoom) {
    if (only && roomId !== only.roomId) continue;
    for (const m of months) {
      if (only && m.month !== only.month) continue;
      const key = `${roomId}|${m.month}`;
      const s = scoreUsage(months, m);
      if (s?.flagged) {
        upserts.push({ room_id: roomId, month: m.month, units: m.units, expected_units: s.expectedUnits, score: s.score });
        if (!status.has(key)) {
          fresh.push({ roomNumber: roomNumber.get(roomId) ?? "?", month: m.month, units: m.units, expectedUnits: s.expectedUnits, score: s.score });
        }
      } else if (status.get(key) === "open") {
        clear.push({ room_id: roomId, month: m.month });
      }
    }
  }

  const admin = createAdminClient();
  if (upserts.length) {
    // the verdict (status) is left as it is; only the numbers are refreshed
    const { error: upErr } = await admin.from("usage_alerts").upsert(upserts, { onConflict: "room_id,month" });
    if (upErr) throw new Error(upErr.message);
  }
  for (const c of clear) {
    await admin.from("usage_alerts").delete().eq("room_id", c.room_id).eq("month", c.month).eq("status", "open");
  }
  await Promise.all(
    fresh.map((f) =>
      notifyStaff(pgId, {
        kind: "usage",
        title: `Room ${f.roomNumber} used ${Math.round(f.units)} units in ${monthLabel(f.month)}`,
        body: `About ${Math.round(f.expectedUnits)} units would be usual for the people staying there. Check for a fault, a leak or a new appliance.`,
        link: "/manager/usage",
      }),
    ),
  );
  return { flagged: upserts.length, fresh };
}
