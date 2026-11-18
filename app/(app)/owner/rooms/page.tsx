import { DoorOpen } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getRates, rateKey } from "@/lib/pg";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { AddRoomForm, RoomCard, type RoomCardData } from "./room-forms";

type RoomQ = {
  id: string;
  number: string;
  floor: number;
  ac: boolean;
  beds: { id: string; label: string; tenants: { full_name: string } | null }[];
  meter_readings: { count: number }[];
};

/** "101" → "102", "A-12" → "A-13"; empty when there is no number to continue from. */
function nextNumber(numbers: string[]) {
  const taken = new Set(numbers);
  const last = [...numbers].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop();
  const m = last ? /^(.*?)(\d+)$/.exec(last) : null;
  if (!m) return "";
  let n = Number(m[2]);
  let candidate: string;
  do {
    n += 1;
    candidate = `${m[1]}${String(n).padStart(m[2].length, "0")}`;
  } while (taken.has(candidate));
  return candidate;
}

export default async function RoomsPage() {
  await requireRole("owner");
  const supabase = await createClient();
  const rates = await getRates();
  const { data } = await supabase
    .from("rooms")
    .select("id, number, floor, ac, beds(id, label, tenants(full_name)), meter_readings(count)")
    .order("floor")
    .order("number");

  const rooms: RoomCardData[] = ((data ?? []) as unknown as RoomQ[]).map((r) => ({
    id: r.id,
    number: r.number,
    floor: r.floor,
    ac: r.ac,
    price: rates[rateKey(r.beds.length, r.ac)] ?? null,
    hasHistory: (r.meter_readings[0]?.count ?? 0) > 0,
    beds: [...r.beds]
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((b) => ({ id: b.id, label: b.label, tenantName: b.tenants?.full_name ?? null })),
  }));
  rooms.sort((a, b) => a.floor - b.floor || a.number.localeCompare(b.number, undefined, { numeric: true }));

  const totalBeds = rooms.reduce((s, r) => s + r.beds.length, 0);
  const floors = [...new Set(rooms.map((r) => r.floor))];
  const lastFloor = floors.length ? floors[floors.length - 1] : 1;
  const lastFloorNumbers = rooms.filter((r) => r.floor === lastFloor).map((r) => r.number);

  return (
    <>
      <PageHeader
        title="Rooms & beds"
        description={`${rooms.length} rooms · ${totalBeds} beds. New beds show up as vacant straight away.`}
      />

      <Card className="mb-6">
        <CardHeader
          title="Add a room"
          description="Beds are labelled A, B, C… You can add or remove beds later."
          action={<Badge tone="success">Food included</Badge>}
        />
        <AddRoomForm suggestedNumber={nextNumber(lastFloorNumbers)} suggestedFloor={lastFloor} rates={rates} />
      </Card>

      {rooms.length === 0 ? (
        <Card>
          <EmptyState icon={<DoorOpen className="size-6" />} title="No rooms yet">
            Add your first room above.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-6">
          {floors.map((f) => (
            <section key={f}>
              <h2 className="mb-2 text-sm font-semibold text-muted">{f === 0 ? "Ground floor" : `Floor ${f}`}</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rooms
                  .filter((r) => r.floor === f)
                  .map((r) => (
                    <RoomCard key={r.id} room={r} />
                  ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
