import Link from "next/link";
import { BedDouble, BedSingle, CalendarClock, DoorOpen } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getRates, rateKey } from "@/lib/pg";
import { addDays, formatRupees, todayIST } from "@/lib/billing";
import { roomTypeLabel } from "@/lib/constants";
import { formatDate, timeAgo } from "@/lib/format";
import { Badge, buttonClass, Card, CardHeader, cn, EmptyState, PageHeader, Stat } from "@/components/ui";
import { LiveRefresh } from "./live-refresh";
import { NumberTicker } from "@/components/magicui/number-ticker";

type RoomQ = {
  id: string;
  number: string;
  floor: number;
  ac: boolean;
  beds: { id: string; label: string; updated_at: string; tenants: { full_name: string; last_day: string | null } | null }[];
};

export const dynamic = "force-dynamic";

export default async function VacanciesPage() {
  await requireRole("owner");
  const supabase = await createClient();
  const [{ data }, rates, { data: holdRows }] = await Promise.all([
    supabase
      .from("rooms")
      .select("id, number, floor, ac, beds(id, label, updated_at, tenants(full_name, last_day))")
      .order("number"),
    getRates(),
    // beds held by a paid token are empty but not free to rent
    supabase.from("bookings").select("bed_id, name, held_until").eq("status", "token_paid").gte("held_until", todayIST()),
  ]);
  const holds = new Map((holdRows ?? []).filter((h) => h.bed_id).map((h) => [h.bed_id as string, h]));
  const rooms = ((data ?? []) as unknown as RoomQ[])
    .map((r) => ({
      ...r,
      sharing: r.beds.length,
      price: rates[rateKey(r.beds.length, r.ac)] ?? 0,
      beds: [...r.beds].sort((a, b) => a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));

  const beds = rooms.flatMap((r) => r.beds.map((b) => ({ ...b, room: r })));
  const vacant = beds.filter((b) => !b.tenants && !holds.has(b.id)).sort((a, b) => a.updated_at.localeCompare(b.updated_at));
  const held = beds.filter((b) => !b.tenants && holds.has(b.id));
  const vacating = beds
    .filter((b) => b.tenants?.last_day)
    .sort((a, b) => a.tenants!.last_day!.localeCompare(b.tenants!.last_day!));
  const occupied = beds.length - vacant.length - held.length;
  const pct = beds.length ? Math.round((occupied / beds.length) * 100) : 0;
  const lostRent = vacant.reduce((s, b) => s + b.room.price, 0);
  const floors = [...new Set(rooms.map((r) => r.floor))].sort((a, b) => a - b);

  return (
    <>
      <PageHeader
        title="Vacancies"
        description="Every bed in the PG. Updates by itself when someone moves in or out."
        action={
          <div className="flex items-center gap-3">
            <LiveRefresh />
            <Link href="/owner/rooms" className={buttonClass("secondary", "sm")}>
              <DoorOpen className="size-4" aria-hidden /> Rooms
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Occupancy" value={<NumberTicker value={pct} suffix="%" />} sub={`${occupied} of ${beds.length} beds filled`} />
        <Stat
          label="Vacant beds"
          value={<NumberTicker value={vacant.length} />}
          tone={vacant.length ? "warning" : "success"}
          sub={held.length ? `ready to rent, plus ${held.length} held by a token` : vacant.length ? "ready to rent" : "Full house"}
        />
        <Stat label="Rent lost per month" value={formatRupees(lostRent)} sub="if empty beds stay empty" tone={lostRent ? "danger" : undefined} />
        <Stat
          label="Vacating soon"
          value={vacating.length}
          sub={vacating.length ? `next on ${formatDate(vacating[0].tenants!.last_day, { day: "numeric", month: "short" })}` : "Nobody has given notice"}
        />
      </div>

      {vacating.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="Vacating soon" description="People who have given notice. Line up the next tenant before the bed is empty." />
          <ul className="divide-y divide-border">
            {vacating.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                    <CalendarClock className="size-4" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      Room {b.room.number} · bed {b.label} · {b.tenants!.full_name}
                    </div>
                    <div className="text-xs text-muted">
                      {roomTypeLabel(b.room.sharing, b.room.ac)} · last day {formatDate(b.tenants!.last_day)}
                    </div>
                  </div>
                </div>
                <Badge tone="primary" className="shrink-0">
                  Free from {formatDate(addDays(b.tenants!.last_day!, 1), { day: "numeric", month: "short" })}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader title="Vacant beds" description={vacant.length ? "Longest empty first" : undefined} />
        {vacant.length === 0 ? (
          <EmptyState icon={<BedDouble className="size-6" />} title="No vacant beds">
            Every bed is taken.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {vacant.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning">
                    <BedSingle className="size-4" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-medium">
                      Room {b.room.number} · bed {b.label}
                    </div>
                    <div className="text-xs text-muted">
                      {roomTypeLabel(b.room.sharing, b.room.ac)} · floor {b.room.floor} · empty since {timeAgo(b.updated_at)}
                    </div>
                  </div>
                </div>
                {b.room.price > 0 && <span className="tabular shrink-0 text-sm text-muted">{formatRupees(b.room.price)}/mo</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="mt-6 space-y-6">
        {floors.map((f) => (
          <section key={f}>
            <h2 className="mb-2 text-sm font-semibold text-muted">{f === 0 ? "Ground floor" : `Floor ${f}`}</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rooms
                .filter((r) => r.floor === f)
                .map((r) => {
                  const free = r.beds.filter((b) => !b.tenants && !holds.has(b.id)).length;
                  return (
                    <Card key={r.id} className="p-4">
                      <div className="mb-3 flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold">Room {r.number}</div>
                          <div className="text-xs text-muted">{roomTypeLabel(r.sharing, r.ac)}</div>
                        </div>
                        {free ? <Badge tone="warning">{free} free</Badge> : <Badge tone="success">Full</Badge>}
                      </div>
                      <div className="grid gap-2">
                        {r.beds.map((b) => (
                          <div
                            key={b.id}
                            className={cn(
                              "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                              b.tenants || holds.has(b.id) ? "border-border bg-surface-2/60" : "border-dashed border-warning bg-warning-soft",
                            )}
                          >
                            <BedSingle className={cn("size-4 shrink-0", b.tenants || holds.has(b.id) ? "text-muted" : "text-warning")} aria-hidden />
                            <span className="text-xs font-medium text-muted">{b.label}</span>
                            <span className={cn("min-w-0 flex-1 truncate", !b.tenants && !holds.has(b.id) && "font-medium text-warning")}>
                              {b.tenants
                                ? b.tenants.full_name
                                : holds.has(b.id)
                                  ? `Held for ${holds.get(b.id)!.name} until ${formatDate(holds.get(b.id)!.held_until, { day: "numeric", month: "short" })}`
                                  : "Vacant"}
                            </span>
                            {b.tenants?.last_day && (
                              <span className="shrink-0 text-xs text-primary">
                                Free from {formatDate(addDays(b.tenants.last_day, 1), { day: "numeric", month: "short" })}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </Card>
                  );
                })}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
