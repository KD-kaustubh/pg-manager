import { Zap } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { monthLabel } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { UsageChart } from "@/components/usage-chart";
import { reviewAlert } from "./actions";
import { RecheckButton } from "./recheck-button";

type Alert = {
  id: string;
  room_id: string;
  month: string;
  units: number;
  expected_units: number;
  score: number;
  status: "open" | "real" | "expected";
  feedback_at: string | null;
};

const VERDICT = { real: "Real problem", expected: "Expected" } as const;

export default async function UsagePage() {
  await requireRole("manager", "owner");
  const supabase = await createClient();
  const [{ data: usage }, { data: alertRows }, { data: rooms }] = await Promise.all([
    supabase.from("room_usage").select("room_id, month, units").order("month"),
    supabase.from("usage_alerts").select("id, room_id, month, units, expected_units, score, status, feedback_at").order("month", { ascending: false }),
    supabase.from("rooms").select("id, number").order("number"),
  ]);
  const alerts = (alertRows ?? []) as Alert[];
  const number = new Map((rooms ?? []).map((r) => [r.id, r.number as string]));
  const flagged = new Set(alerts.filter((a) => a.status !== "expected").map((a) => `${a.room_id}|${a.month}`));
  const open = alerts.filter((a) => a.status === "open");
  const reviewed = alerts.filter((a) => a.status !== "open");

  // the last 12 readings of each room, oldest first
  const byRoom = new Map<string, { month: string; units: number; flagged: boolean }[]>();
  for (const u of usage ?? []) {
    const list = byRoom.get(u.room_id) ?? [];
    list.push({ month: u.month, units: Number(u.units), flagged: flagged.has(`${u.room_id}|${u.month}`) });
    byRoom.set(u.room_id, list.slice(-12));
  }

  return (
    <>
      <PageHeader
        title="Electricity usage"
        description="Each room is compared with its own past months, per person staying, so a new tenant does not look like a fault."
        action={<RecheckButton />}
      />

      <Card>
        <CardHeader
          title="Unusual months"
          description={open.length ? "Check the room, then say what it was. Confirmed problems are left out when judging later months." : undefined}
        />
        {open.length === 0 ? (
          <EmptyState icon={<Zap className="size-6" />} title="Nothing unusual">
            New readings are checked as they are saved.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {open.map((a) => (
              <li key={a.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">Room {number.get(a.room_id)}</span>
                    <span className="text-sm text-muted">{monthLabel(a.month)}</span>
                    <Badge tone="warning">{(Number(a.units) / Math.max(1, Number(a.expected_units))).toFixed(1)}× usual</Badge>
                  </div>
                  <p className="tabular mt-1 text-sm text-muted">
                    {Math.round(Number(a.units))} units used, about {Math.round(Number(a.expected_units))} expected · score {Number(a.score).toFixed(1)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(["real", "expected"] as const).map((s) => (
                    <form key={s} action={reviewAlert}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="status" value={s} />
                      <SubmitButton size="sm" variant={s === "real" ? "primary" : "secondary"}>
                        {VERDICT[s]}
                      </SubmitButton>
                    </form>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {reviewed.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="Reviewed" />
          <ul className="divide-y divide-border">
            {reviewed.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                <span className="text-sm">
                  Room {number.get(a.room_id)}, {monthLabel(a.month)}: {Math.round(Number(a.units))} units
                </span>
                <span className="flex items-center gap-3">
                  <Badge tone={a.status === "real" ? "danger" : "neutral"}>{VERDICT[a.status as "real" | "expected"]}</Badge>
                  {a.feedback_at && <span className="text-xs text-muted">{formatDate(a.feedback_at)}</span>}
                  <form action={reviewAlert}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="status" value="open" />
                    <SubmitButton size="sm" variant="ghost" aria-label={`Reopen room ${number.get(a.room_id)}, ${monthLabel(a.month)}`}>
                      Reopen
                    </SubmitButton>
                  </form>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <h2 className="mt-8 mb-3 text-lg font-semibold">Units per month</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[...byRoom.entries()]
          .sort(([a], [b]) => (number.get(a) ?? "").localeCompare(number.get(b) ?? "", undefined, { numeric: true }))
          .map(([roomId, data]) => (
            <Card key={roomId} className="p-4">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-sm font-semibold">Room {number.get(roomId)}</span>
                <span className="tabular text-xs text-muted">latest {Math.round(data[data.length - 1]?.units ?? 0)} units</span>
              </div>
              <UsageChart room={number.get(roomId) ?? ""} data={data} />
            </Card>
          ))}
      </div>
    </>
  );
}
