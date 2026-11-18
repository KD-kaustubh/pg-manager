import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPg, getRates, rateKey } from "@/lib/pg";
import { todayIST } from "@/lib/billing";
import { roomTypeLabel } from "@/lib/constants";
import { Notice, PageHeader } from "@/components/ui";
import { AddTenantForm, type VacantBed } from "./add-tenant-form";

type RoomQ = {
  number: string;
  floor: number;
  ac: boolean;
  beds: { id: string; label: string; tenant_id: string | null }[];
};
type BookingQ = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  bed_id: string | null;
  move_in_date: string | null;
  status: string;
  token_amount: number;
  held_until: string | null;
};

export default async function NewTenantPage({ searchParams }: { searchParams: Promise<{ booking?: string }> }) {
  await requireRole("manager", "owner");
  const { booking: bookingId } = await searchParams;
  const supabase = await createClient();
  const today = todayIST();
  const [{ data: rooms }, { data: holds }, pg, rates] = await Promise.all([
    supabase.from("rooms").select("number, floor, ac, beds(id, label, tenant_id)").order("number"),
    supabase
      .from("bookings")
      .select("id, name, phone, email, bed_id, move_in_date, status, token_amount, held_until")
      .or(`status.eq.token_paid${bookingId && /^[0-9a-f-]{36}$/i.test(bookingId) ? `,id.eq.${bookingId}` : ""}`),
    getPg(),
    getRates(),
  ]);

  const bookings = (holds ?? []) as BookingQ[];
  const booking = bookingId ? bookings.find((b) => b.id === bookingId && b.status !== "converted" && b.status !== "cancelled") : undefined;
  // beds held by a paid token (for someone other than the person being added)
  const heldFor = new Map(
    bookings
      .filter((b) => b.status === "token_paid" && b.bed_id && b.held_until && b.held_until >= today && b.id !== booking?.id)
      .map((b) => [b.bed_id as string, b.name]),
  );

  const vacant: VacantBed[] = ((rooms ?? []) as RoomQ[])
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
    .flatMap((r) =>
      r.beds
        .filter((b) => !b.tenant_id)
        .sort((a, b) => a.label.localeCompare(b.label))
        .map((b) => ({
          id: b.id,
          label: `Room ${r.number} · bed ${b.label}${heldFor.has(b.id) ? ` · held for ${heldFor.get(b.id)}` : ""}`,
          type: roomTypeLabel(r.beds.length, r.ac),
          rent: rates[rateKey(r.beds.length, r.ac)] ?? 0,
        })),
    );

  const tokenPaid = booking?.status === "token_paid" ? Number(booking.token_amount) : 0;

  return (
    <>
      <Link href={booking ? "/manager/bookings" : "/manager/tenants"} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" aria-hidden /> {booking ? "Bookings" : "Tenants"}
      </Link>
      <PageHeader title="Add tenant" description="Give them a bed and a login, and keep their documents in one place." />
      {booking && (
        <div className="mb-4">
          <Notice tone="primary">
            Filled in from {booking.name}&apos;s booking. Add their email if it&apos;s missing, check the bed, then add them.
          </Notice>
        </div>
      )}
      <AddTenantForm
        vacant={vacant}
        deposit={pg.deposit_amount}
        maintenance={pg.maintenance_fee}
        noticeDays={pg.notice_days}
        prefill={
          booking
            ? {
                bookingId: booking.id,
                name: booking.name,
                phone: booking.phone,
                email: booking.email ?? "",
                bedId: booking.bed_id,
                moveIn: booking.move_in_date && booking.move_in_date >= today ? booking.move_in_date : today,
                tokenPaid,
              }
            : undefined
        }
      />
    </>
  );
}
