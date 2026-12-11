import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BedSingle, CalendarCheck, Check, Coffee, MapPin, Moon, Phone, Snowflake, Sun, UtensilsCrossed, Wind } from "lucide-react";
import { getListing } from "@/lib/listing";
import { rateKey } from "@/lib/pg";
import { photoUrl } from "@/lib/pg";
import { formatRupees, todayIST } from "@/lib/billing";
import { GENDERS, roomTypeLabel } from "@/lib/constants";
import { DAYS, formatDate } from "@/lib/format";
import { Badge, buttonClass, Card, CardHeader, cn } from "@/components/ui";
import { Kolam, KolamMark } from "@/components/kolam";
import { NumberTicker } from "@/components/magicui/number-ticker";
import { ThemeToggle } from "@/components/theme-toggle";
import { BorderBeam } from "@/components/magicui/border-beam";
import { BookingForm, type TypeOption } from "./booking-form";

export const dynamic = "force-dynamic"; // bed availability must be current

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const listing = await getListing((await params).slug);
  if (!listing) return { title: "PG not found" };
  const from = Math.min(...listing.types.map((t) => t.monthly_rent ?? Infinity));
  const title = `${listing.name}${listing.city ? `, ${listing.city}` : ""}`;
  const description = `${GENDERS[listing.gender]} PG with food included${Number.isFinite(from) ? `, from ${formatRupees(from)} a month` : ""}. See prices and free beds, and book a visit.`;
  // the preview card people see when the link is shared on WhatsApp and elsewhere
  const images = listing.photos.length ? [photoUrl(listing.photos[0])] : undefined;
  return {
    title,
    description,
    openGraph: { title, description, type: "website", images },
    twitter: { card: images ? "summary_large_image" : "summary", title, description, images },
  };
}

export default async function ListingPage({ params }: Props) {
  const { slug } = await params;
  const listing = await getListing(slug);
  if (!listing) notFound();

  const today = todayIST();
  const todayDow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const menuToday = listing.menu.find((m) => m.day_of_week === todayDow);
  const freeBeds = listing.types.reduce((s, t) => s + t.vacant_now, 0);
  const prices = listing.types.map((t) => t.monthly_rent).filter((p): p is number => p !== null);
  const from = prices.length ? Math.min(...prices) : null;
  const refundable = Math.max(0, listing.deposit_amount - listing.maintenance_fee);
  const short = (d: string) => formatDate(d, { day: "numeric", month: "short" });

  const options: TypeOption[] = listing.types.map((t) => ({
    key: rateKey(t.sharing, t.ac),
    label: roomTypeLabel(t.sharing, t.ac),
    rent: t.monthly_rent,
    vacant: t.vacant_now,
    nextFree: t.next_free ? short(t.next_free) : null,
  }));

  return (
    <div className="min-h-dvh pb-24 md:pb-0">
      <a
        href="#rooms"
        className="sr-only z-50 rounded-lg bg-surface px-4 py-3 text-sm font-semibold text-text shadow-lift focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to rooms and prices
      </a>
      {/* ---------------------------------------------------------------- hero */}
      <header className="relative overflow-hidden bg-panel text-panel-text">
        <div aria-hidden className="kolam-dots absolute inset-0 text-white/[0.05]" />
        <div className="relative mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 pt-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-fg">
              <KolamMark className="size-6" />
            </span>
            <span className="truncate text-sm font-semibold text-panel-muted">{listing.city ?? "PG"}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <ThemeToggle />
            {listing.phone && (
              <a
                href={`tel:${listing.phone}`}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-3.5 text-sm font-semibold hover:bg-white/10"
              >
                <Phone className="size-4" aria-hidden /> Call
              </a>
            )}
          </div>
        </div>

        <div className="relative mx-auto grid max-w-5xl items-center gap-8 px-4 pt-10 pb-14 sm:px-6 md:grid-cols-[1.3fr_1fr] md:pt-14 md:pb-20">
          <div>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">{GENDERS[listing.gender]} PG</span>
              <span className="rounded-full bg-accent px-3 py-1 text-xs font-bold text-accent-fg">Food included</span>
            </div>
            <h1 className="mt-5 text-[40px] leading-[1.02] font-extrabold tracking-tight sm:text-6xl">{listing.name}</h1>
            {(listing.address || listing.city) && (
              <p className="mt-4 flex items-start gap-2 text-[15px] text-panel-muted">
                <MapPin className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                {[listing.address, listing.city].filter(Boolean).join(", ")}
              </p>
            )}
            {listing.description && <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-panel-text/90">{listing.description}</p>}

            <dl className="mt-8 grid max-w-md grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/10">
              <div className="bg-panel/80 p-4">
                <dt className="text-xs text-panel-muted">Beds free now</dt>
                <dd className="font-display mt-1 text-3xl font-bold text-accent">
                  <NumberTicker value={freeBeds} />
                </dd>
              </div>
              <div className="bg-panel/80 p-4">
                <dt className="text-xs text-panel-muted">Rent with 3 meals</dt>
                <dd className="font-display mt-1 text-3xl font-bold">
                  {from !== null ? (
                    <>
                      <span className="text-base font-semibold text-panel-muted">from </span>
                      <NumberTicker value={from} prefix="₹" />
                    </>
                  ) : (
                    "Ask us"
                  )}
                </dd>
              </div>
            </dl>

            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#book" className={buttonClass("accent", "lg")}>
                <CalendarCheck className="size-5" aria-hidden /> Book a visit
              </a>
              <a href="#rooms" className="inline-flex h-12 items-center rounded-xl border border-white/20 px-5 font-semibold hover:bg-white/10">
                See rooms and prices
              </a>
            </div>
          </div>

          {listing.photos.length > 0 ? (
            <div className="grid grid-cols-2 gap-3">
              {listing.photos.slice(0, 3).map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={p}
                  src={photoUrl(p)}
                  alt={`${listing.name} photo ${i + 1}`}
                  className={cn("w-full rounded-2xl object-cover ring-1 ring-white/10", i === 0 ? "col-span-2 aspect-[16/10]" : "aspect-square")}
                />
              ))}
            </div>
          ) : (
            <Kolam n={5} className="mx-auto hidden w-full max-w-sm text-panel-muted md:block" />
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-12 px-4 py-12 sm:px-6">
        {/* ---------------------------------------------------------------- rooms */}
        <section id="rooms" aria-labelledby="rooms-heading" className="scroll-mt-6">
          <h2 id="rooms-heading" className="text-3xl font-bold">
            Rooms and prices
          </h2>
          <p className="mt-1.5 text-muted">Per person, per month. Breakfast, lunch and dinner are included in every room.</p>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listing.types.map((t) => {
              const free = t.vacant_now > 0;
              return (
                <Card
                  key={rateKey(t.sharing, t.ac)}
                  className={cn("flex flex-col p-5 transition-[border-color,transform] duration-200 hover:-translate-y-0.5", free && "border-primary/40")}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display text-lg font-bold">{t.sharing === 1 ? "Single room" : `${t.sharing}-sharing`}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-sm text-muted">
                        {t.ac ? <Snowflake className="size-4 text-primary" aria-hidden /> : <Wind className="size-4" aria-hidden />}
                        {t.ac ? "AC" : "Non-AC"}
                      </div>
                    </div>
                    {free ? (
                      <Badge tone="success">{t.vacant_now} free</Badge>
                    ) : t.next_free ? (
                      <Badge tone="primary">From {short(t.next_free)}</Badge>
                    ) : (
                      <Badge>Full</Badge>
                    )}
                  </div>
                  <div className="font-display tabular mt-6 text-4xl font-bold tracking-tight">
                    {t.monthly_rent !== null ? formatRupees(t.monthly_rent) : "Ask us"}
                    {t.monthly_rent !== null && <span className="text-sm font-medium text-muted"> / month</span>}
                  </div>
                  <div className="mt-4 flex items-center gap-1.5 border-t border-border pt-3 text-xs text-muted">
                    <BedSingle className="size-3.5" aria-hidden /> {t.total_beds} bed{t.total_beds === 1 ? "" : "s"} of this type
                  </div>
                </Card>
              );
            })}
          </div>
        </section>

        {/* ---------------------------------------------------------------- what you get + rules */}
        <div className="grid gap-4 lg:grid-cols-2">
          {listing.amenities.length > 0 && (
            <Card>
              <CardHeader title="What you get" />
              <ul className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 text-sm sm:p-5">
                {listing.amenities.map((a) => (
                  <li key={a} className="flex items-start gap-2">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success-soft text-success">
                      <Check className="size-3.5" aria-hidden />
                    </span>
                    {a}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="Deposit and notice" description="The same rules for everyone, shown up front." />
            <ul className="space-y-3 p-4 text-sm sm:p-5">
              {[
                `Security deposit of ${formatRupees(listing.deposit_amount)}. ${formatRupees(listing.maintenance_fee)} of it is a one-time maintenance charge and is not refunded.`,
                `Give ${listing.notice_days} days' notice before leaving and you get back ${formatRupees(refundable)}, minus your final electricity bill.`,
                "With less notice, rent for the missing days is also taken off.",
                "Electricity is by the room's meter, shared by the people in the room.",
                "Your first and last month are charged only for the days you stay.",
              ].map((rule) => (
                <li key={rule} className="flex gap-2.5">
                  <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
                  {rule}
                </li>
              ))}
            </ul>
          </Card>
        </div>

        {/* ---------------------------------------------------------------- menu */}
        {menuToday && (
          <Card className="overflow-hidden">
            <CardHeader
              title={`On the menu today (${DAYS[todayDow]})`}
              description="Home-cooked, included in the rent."
              action={<UtensilsCrossed className="size-4 text-muted" aria-hidden />}
            />
            <dl className="grid gap-px bg-border text-sm sm:grid-cols-3">
              {[
                { label: "Breakfast", icon: Coffee, value: menuToday.breakfast },
                { label: "Lunch", icon: Sun, value: menuToday.lunch },
                { label: "Dinner", icon: Moon, value: menuToday.dinner },
              ].map(({ label, icon: Icon, value }) => (
                <div key={label} className="flex gap-3 bg-surface p-4 sm:p-5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-warning">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div>
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd className="mt-0.5 font-medium">{value || "—"}</dd>
                  </div>
                </div>
              ))}
            </dl>
          </Card>
        )}

        {/* ---------------------------------------------------------------- booking */}
        <section id="book" className="scroll-mt-6">
          <Card className="relative overflow-hidden">
            <BorderBeam />
            <CardHeader title="Book a visit" description="Come and see the room before you decide." />
            {options.length === 0 ? (
              <p className="p-4 text-sm text-muted sm:p-5">Rooms haven&apos;t been added yet. Please call us.</p>
            ) : (
              <BookingForm
                slug={slug}
                types={options}
                token={listing.token_amount}
                deposit={listing.deposit_amount}
                today={today}
                paymentsOn={Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)}
              />
            )}
          </Card>
        </section>
      </main>

      <footer className="border-t border-border py-8 text-center text-sm text-muted">
        {listing.name}
        {listing.phone ? ` · ${listing.phone}` : ""}
      </footer>

      {/* phones: the booking action is always one tap away */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-border bg-surface/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        {listing.phone && (
          <a href={`tel:${listing.phone}`} className={buttonClass("secondary", "lg", "shrink-0")} aria-label={`Call ${listing.name}`}>
            <Phone className="size-5" aria-hidden />
          </a>
        )}
        <a href="#book" className={buttonClass("accent", "lg", "flex-1")}>
          <CalendarCheck className="size-5" aria-hidden /> Book a visit
        </a>
      </div>
    </div>
  );
}
