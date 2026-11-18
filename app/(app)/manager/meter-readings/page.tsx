import { Gauge } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { daysInMonth, monthLabel, monthStart, stayDays, todayIST } from "@/lib/billing";
import { Card, CardHeader, EmptyState, Input, PageHeader, buttonClass } from "@/components/ui";
import { ReadingRow, type RoomRow } from "./reading-row";
import { GenerateInvoices } from "./generate-invoices";

type RoomQ = { id: string; number: string; floor: number; ac: boolean };
type ReadingQ = {
  room_id: string;
  month: string;
  prev_reading: number;
  curr_reading: number;
  rate_per_unit: number;
  total_amount: number;
  occupants: number;
  photo_path: string | null;
};
type TenantQ = { id: string; full_name: string; room_id: string | null; move_in: string; move_out: string | null; last_day: string | null };

export default async function MeterReadingsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireRole("manager", "owner");
  const sp = await searchParams;
  const month = monthStart(sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : todayIST());

  const supabase = await createClient();
  const [{ data: roomData }, { data: readingData }, { data: tenantData }, { count: invoiceCount }] = await Promise.all([
    supabase.from("rooms").select("id, number, floor, ac").order("number"),
    supabase
      .from("meter_readings")
      .select("room_id, month, prev_reading, curr_reading, rate_per_unit, total_amount, occupants, photo_path")
      .lte("month", month)
      .order("month", { ascending: false }),
    supabase.from("tenants").select("id, full_name, room_id, move_in, move_out, last_day"),
    supabase.from("invoices").select("id", { count: "exact", head: true }).eq("month", month),
  ]);

  const rooms = (roomData ?? []) as RoomQ[];
  const readings = (readingData ?? []) as ReadingQ[];
  const lastRate = readings[0] ? Number(readings[0].rate_per_unit) : 9;
  const dim = daysInMonth(month);

  // Everyone who stayed at least a day this month, with their days (same rule and order as the database split).
  const stays = ((tenantData ?? []) as TenantQ[])
    .map((t) => ({ ...t, days: stayDays(month, t.move_in, t.move_out ?? t.last_day) }))
    .filter((t) => t.days > 0)
    .sort((a, b) => a.full_name.localeCompare(b.full_name) || a.id.localeCompare(b.id));

  const rows: RoomRow[] = rooms
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
    .map((r) => {
      const mine = readings.filter((x) => x.room_id === r.id);
      const thisMonth = mine.find((x) => x.month === month);
      const before = mine.find((x) => x.month < month);
      return {
        roomId: r.id,
        number: r.number,
        floor: r.floor,
        ac: r.ac,
        people: stays.filter((t) => t.room_id === r.id).map((t) => ({ name: t.full_name, days: t.days })),
        daysInMonth: dim,
        prev: before ? Number(before.curr_reading) : null,
        prevUnits: before ? Number(before.curr_reading) - Number(before.prev_reading) : null,
        existing: thisMonth
          ? { prev: Number(thisMonth.prev_reading), curr: Number(thisMonth.curr_reading), rate: Number(thisMonth.rate_per_unit) }
          : null,
        hasPhoto: Boolean(thisMonth?.photo_path),
        defaultRate: before ? Number(before.rate_per_unit) : lastRate,
      };
    });
  const done = rows.filter((r) => r.existing).length;
  const billable = stays.length;
  const missingBills = Math.max(0, billable - (invoiceCount ?? 0));

  return (
    <>
      <PageHeader
        title="Meter readings"
        description="Enter one reading per room. The bill is shared by the people in the room, by the days each stayed, and added to their rent."
        action={
          <form className="flex items-center gap-2">
            <Input type="month" name="month" defaultValue={month.slice(0, 7)} className="w-40" aria-label="Billing month" />
            <button className={buttonClass("secondary")}>Go</button>
          </form>
        }
      />

      <Card className="mb-6 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-sm font-semibold">Rent bills for {monthLabel(month)}</div>
            <p className="mt-0.5 text-sm text-muted">
              {invoiceCount ?? 0} of {billable} tenants have a bill. Rent is charged for the days stayed. A reading saved after
              someone has paid goes on their next bill.
            </p>
          </div>
          <GenerateInvoices month={month} missing={missingBills} />
        </div>
      </Card>

      <Card>
        <CardHeader
          title={`Readings for ${monthLabel(month)}`}
          description={`${done} of ${rows.length} rooms entered`}
          action={
            <div className="h-2 w-32 overflow-hidden rounded-full bg-surface-2" aria-hidden>
              <div className="h-full rounded-full bg-primary" style={{ width: `${rows.length ? (done / rows.length) * 100 : 0}%` }} />
            </div>
          }
        />
        {rows.length === 0 ? (
          <EmptyState icon={<Gauge className="size-6" />} title="No rooms yet">
            The owner adds rooms on the Rooms screen.
          </EmptyState>
        ) : (
          <div className="divide-y divide-border">
            {rows.map((r) => (
              <ReadingRow key={`${r.roomId}-${month}`} room={r} month={month} />
            ))}
          </div>
        )}
      </Card>
    </>
  );
}
