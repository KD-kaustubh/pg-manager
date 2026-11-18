import Link from "next/link";
import { CalendarCheck, ExternalLink, MessageCircle, Phone, UserPlus } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getPg, siteUrl } from "@/lib/pg";
import { formatRupees, todayIST } from "@/lib/billing";
import { roomTypeLabel } from "@/lib/constants";
import { formatDate, timeAgo } from "@/lib/format";
import { Badge, buttonClass, Card, cn, EmptyState, Notice, PageHeader, type Tone } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { setBookingStatus } from "./actions";

type Status = "new" | "contacted" | "visited" | "token_paid" | "converted" | "cancelled";
type Booking = {
  id: string;
  sharing: number;
  ac: boolean;
  name: string;
  phone: string;
  email: string | null;
  visit_at: string | null;
  move_in_date: string | null;
  message: string | null;
  status: Status;
  token_amount: number;
  held_until: string | null;
  created_at: string;
  beds: { label: string; rooms: { number: string } | null } | null;
};

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  new: { label: "New", tone: "danger" },
  contacted: { label: "Called", tone: "warning" },
  visited: { label: "Visited", tone: "primary" },
  token_paid: { label: "Token paid", tone: "success" },
  converted: { label: "Moved in", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

const FILTERS = [
  { key: "open", label: "To follow up" },
  { key: "token_paid", label: "Token paid" },
  { key: "done", label: "Closed" },
  { key: "all", label: "All" },
] as const;

const NEXT: Partial<Record<Status, { to: Status; label: string }[]>> = {
  new: [{ to: "contacted", label: "Mark called" }],
  contacted: [{ to: "visited", label: "Mark visited" }],
};

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireRole("manager", "owner");
  const show = (await searchParams).show ?? "open";
  const filter = FILTERS.find((f) => f.key === show)?.key ?? "open";

  const supabase = await createClient();
  const [{ data }, pg, origin] = await Promise.all([
    supabase
      .from("bookings")
      .select("id, sharing, ac, name, phone, email, visit_at, move_in_date, message, status, token_amount, held_until, created_at, beds(label, rooms(number))")
      .order("created_at", { ascending: false })
      .limit(200),
    getPg(),
    siteUrl(),
  ]);
  const all = (data ?? []) as unknown as Booking[];
  const today = todayIST();
  const isOpen = (b: Booking) => b.status === "new" || b.status === "contacted" || b.status === "visited";
  const counts = {
    open: all.filter(isOpen).length,
    token_paid: all.filter((b) => b.status === "token_paid").length,
    done: all.filter((b) => b.status === "converted" || b.status === "cancelled").length,
    all: all.length,
  };
  const list = all.filter((b) =>
    filter === "all" ? true : filter === "open" ? isOpen(b) : filter === "token_paid" ? b.status === "token_paid" : b.status === "converted" || b.status === "cancelled",
  );
  const link = pg.slug && pg.listing_enabled ? `${origin}/p/${pg.slug}` : null;

  return (
    <>
      <PageHeader
        title="Bookings"
        description="People who asked for a visit or paid a token on your public page."
        action={
          link ? (
            <a href={link} target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
              <ExternalLink className="size-4" aria-hidden /> Public page
            </a>
          ) : undefined
        }
      />

      {!link && (
        <div className="mb-4">
          <Notice tone="warning">Your public page is switched off, so nobody can send requests. The owner can turn it on in Settings.</Notice>
        </div>
      )}

      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/manager/bookings?show=${f.key}`}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
              filter === f.key ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface text-muted hover:text-text",
            )}
          >
            {f.label} <span className="tabular ml-1 opacity-70">{counts[f.key]}</span>
          </Link>
        ))}
      </div>

      <Card>
        {list.length === 0 ? (
          <EmptyState icon={<CalendarCheck className="size-6" />} title="Nothing here">
            {filter === "open" ? "No one is waiting for a call. Share your public page to get more enquiries." : "No bookings match this filter."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((b) => {
              const s = STATUS[b.status];
              const holdOver = b.status === "token_paid" && b.held_until !== null && b.held_until < today;
              const wa = `https://wa.me/91${b.phone.replace(/^\+?91/, "")}?text=${encodeURIComponent(`Hi ${b.name.split(" ")[0]}, this is ${pg.name}. Thanks for your enquiry.`)}`;
              const closed = b.status === "converted" || b.status === "cancelled";
              return (
                <li key={b.id} className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{b.name}</span>
                      <Badge tone={s.tone}>{s.label}</Badge>
                      <span className="text-xs text-muted">{roomTypeLabel(b.sharing, b.ac)}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      {b.move_in_date && <>Wants to move in {formatDate(b.move_in_date)} · </>}
                      {b.visit_at && (
                        <>
                          Visit{" "}
                          {new Date(b.visit_at).toLocaleString("en-IN", {
                            timeZone: "Asia/Kolkata",
                            day: "numeric",
                            month: "short",
                            hour: "numeric",
                            minute: "2-digit",
                          })}{" "}
                          ·{" "}
                        </>
                      )}
                      asked {timeAgo(b.created_at)}
                    </div>
                    {b.status === "token_paid" && (
                      <p className={cn("mt-1 text-xs", holdOver ? "text-danger" : "text-success")}>
                        {formatRupees(b.token_amount)} token paid
                        {b.beds?.rooms ? ` · holding room ${b.beds.rooms.number} bed ${b.beds.label}` : " · no bed could be held"}
                        {b.held_until ? (holdOver ? ` · hold ran out on ${formatDate(b.held_until)}` : ` until ${formatDate(b.held_until)}`) : ""}
                      </p>
                    )}
                    {b.message && <p className="mt-1.5 text-sm">&ldquo;{b.message}&rdquo;</p>}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <a href={`tel:${b.phone}`} className={buttonClass("secondary", "sm")} aria-label={`Call ${b.name}`}>
                      <Phone className="size-3.5" aria-hidden /> {b.phone}
                    </a>
                    <a href={wa} target="_blank" rel="noreferrer" className={buttonClass("secondary", "sm")} aria-label={`WhatsApp ${b.name}`}>
                      <MessageCircle className="size-3.5" aria-hidden /> WhatsApp
                    </a>
                    {!closed &&
                      (NEXT[b.status] ?? []).map((step) => (
                        <form key={step.to} action={setBookingStatus}>
                          <input type="hidden" name="id" value={b.id} />
                          <input type="hidden" name="status" value={step.to} />
                          <SubmitButton size="sm" variant="secondary">
                            {step.label}
                          </SubmitButton>
                        </form>
                      ))}
                    {!closed && (
                      <>
                        <Link href={`/manager/tenants/new?booking=${b.id}`} className={buttonClass("primary", "sm")}>
                          <UserPlus className="size-3.5" aria-hidden /> Add as tenant
                        </Link>
                        <form action={setBookingStatus}>
                          <input type="hidden" name="id" value={b.id} />
                          <input type="hidden" name="status" value="cancelled" />
                          <SubmitButton size="sm" variant="ghost">
                            Cancel
                          </SubmitButton>
                        </form>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
