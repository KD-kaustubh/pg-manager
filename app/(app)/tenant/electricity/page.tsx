import { Zap } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMyTenant } from "@/lib/tenant";
import { daysInMonth, formatINR, monthLabel, stayDays } from "@/lib/billing";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { MeterPhotoLink } from "./meter-photo-link";

type Reading = {
  id: string;
  month: string;
  prev_reading: number;
  curr_reading: number;
  rate_per_unit: number;
  occupants: number;
  total_amount: number;
  photo_path: string | null;
};

export default async function ElectricityPage() {
  const session = await requireRole("tenant");
  const tenant = await getMyTenant(session.userId);
  const supabase = await createClient();

  // RLS: only readings for the tenant's own room in the months they stayed, and only their own share
  const [{ data: readingRows }, { data: chargeRows }] = await Promise.all([
    supabase
      .from("meter_readings")
      .select("id, month, prev_reading, curr_reading, rate_per_unit, occupants, total_amount, photo_path")
      .order("month", { ascending: false })
      .limit(12),
    supabase.from("electricity_charges").select("reading_id, units_share, amount"),
  ]);
  const readings = (readingRows ?? []) as Reading[];
  const myShare = new Map((chargeRows ?? []).map((c) => [c.reading_id as string, c as { units_share: number; amount: number }]));
  const latest = readings[0];
  const share = (id: string) => (myShare.has(id) ? formatINR(myShare.get(id)!.amount) : "—");
  const units = (r: Reading) => Number(r.curr_reading) - Number(r.prev_reading);

  const myDays = latest && tenant ? stayDays(latest.month, tenant.move_in, tenant.move_out ?? tenant.last_day) : 0;
  const fullMonth = latest ? myDays === daysInMonth(latest.month) : true;

  return (
    <>
      <PageHeader
        title="Electricity"
        description={
          tenant?.room
            ? `Room ${tenant.room.number} has one meter. The bill is shared by everyone in the room, by the days each person stayed.`
            : undefined
        }
      />

      {!latest ? (
        <Card>
          <EmptyState icon={<Zap className="size-6" />} title="No meter readings yet">
            Your room&apos;s electricity bill will appear here once the manager enters the meter reading.
          </EmptyState>
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div>
                <div className="text-sm text-muted">Your share · {monthLabel(latest.month)}</div>
                <div className="tabular mt-1 text-3xl font-semibold tracking-tight">{share(latest.id)}</div>
                <div className="mt-1 text-sm text-muted">Added to your rent bill</div>
              </div>
              <div className="grid size-12 place-items-center rounded-full bg-warning-soft text-warning">
                <Zap className="size-6" aria-hidden />
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-px border-t border-border bg-border text-sm sm:grid-cols-4">
              {[
                ["Previous reading", Number(latest.prev_reading)],
                ["Current reading", Number(latest.curr_reading)],
                ["Units used", units(latest)],
                ["Rate", `${formatINR(latest.rate_per_unit)} / unit`],
              ].map(([k, v]) => (
                <div key={k as string} className="bg-surface p-4">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="tabular mt-0.5 font-medium">{typeof v === "number" ? v.toLocaleString("en-IN") : v}</dd>
                </div>
              ))}
            </dl>

            <div className="border-t border-border bg-surface-2/50 p-5 text-sm">
              <p className="font-medium">How your share was worked out</p>
              <p className="tabular mt-1 text-muted">
                {units(latest).toLocaleString("en-IN")} units × {formatINR(latest.rate_per_unit)} = {formatINR(latest.total_amount)}{" "}
                for the room
                {latest.occupants > 1 ? (
                  <>
                    , shared between {latest.occupants} people
                    {fullMonth ? "" : ` by days stayed (you stayed ${myDays} of ${daysInMonth(latest.month)} days)`}. Your share is{" "}
                    <span className="font-medium text-text">{share(latest.id)}</span>.
                  </>
                ) : (
                  ". You were the only one in the room, so the whole bill is yours."
                )}
              </p>
              {latest.photo_path && (
                <div className="mt-3">
                  <MeterPhotoLink readingId={latest.id} />
                </div>
              )}
            </div>
          </Card>

          {readings.length > 1 && (
            <Card className="mt-6">
              <CardHeader title="Past months" />
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr className="border-b border-border">
                      <th className="px-4 py-2 font-medium sm:px-5">Month</th>
                      <th className="px-4 py-2 text-right font-medium">Units</th>
                      <th className="px-4 py-2 text-right font-medium">Room bill</th>
                      <th className="px-4 py-2 text-right font-medium sm:px-5">Your share</th>
                    </tr>
                  </thead>
                  <tbody className="tabular divide-y divide-border">
                    {readings.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 sm:px-5">{monthLabel(r.month)}</td>
                        <td className="px-4 py-2.5 text-right">{units(r).toLocaleString("en-IN")}</td>
                        <td className="px-4 py-2.5 text-right">{formatINR(r.total_amount)}</td>
                        <td className="px-4 py-2.5 text-right font-medium sm:px-5">{share(r.id)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </>
  );
}
