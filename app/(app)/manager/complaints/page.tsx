import Link from "next/link";
import { MessageSquareWarning } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { COMPLAINT_STATUS, type ComplaintStatus } from "@/lib/constants";
import { formatDate, timeAgo } from "@/lib/format";
import { Badge, Card, EmptyState, PageHeader, cn } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { setComplaintStatus } from "./actions";

type Complaint = {
  id: string;
  category: string;
  description: string;
  status: ComplaintStatus;
  created_at: string;
  resolved_at: string | null;
  tenants: { full_name: string; phone: string | null } | null;
  rooms: { number: string } | null;
};

const FILTERS = [
  { key: "active", label: "Needs action" },
  { key: "open", label: "Open" },
  { key: "in_progress", label: "In progress" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
] as const;

const NEXT_STEP: Record<ComplaintStatus, { to: ComplaintStatus; label: string }[]> = {
  open: [
    { to: "in_progress", label: "Start work" },
    { to: "resolved", label: "Mark resolved" },
  ],
  in_progress: [{ to: "resolved", label: "Mark resolved" }],
  resolved: [{ to: "open", label: "Reopen" }],
};

export default async function ManagerComplaintsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireRole("manager", "owner");
  const status = (await searchParams).status ?? "active";
  const filter = FILTERS.find((f) => f.key === status)?.key ?? "active";

  const supabase = await createClient();
  // load only the chosen tab (newest 200); the tab counts are head-only queries
  let query = supabase
    .from("complaints")
    .select("id, category, description, status, created_at, resolved_at, tenants(full_name, phone), rooms(number)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (filter === "active") query = query.neq("status", "resolved");
  else if (filter !== "all") query = query.eq("status", filter);
  const count = (s?: ComplaintStatus) => {
    const q = supabase.from("complaints").select("id", { count: "exact", head: true });
    return s ? q.eq("status", s) : q;
  };
  const [{ data }, open, inProgress, resolved, total] = await Promise.all([
    query,
    count("open"),
    count("in_progress"),
    count("resolved"),
    count(),
  ]);
  const list = (data ?? []) as unknown as Complaint[];
  const counts = {
    active: (total.count ?? 0) - (resolved.count ?? 0),
    open: open.count ?? 0,
    in_progress: inProgress.count ?? 0,
    resolved: resolved.count ?? 0,
    all: total.count ?? 0,
  };

  return (
    <>
      <PageHeader title="Complaints" description="Everything tenants have reported, newest first." />

      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/manager/complaints?status=${f.key}`}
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
          <EmptyState icon={<MessageSquareWarning className="size-6" />} title="Nothing here">
            {filter === "active" ? "All complaints are resolved. Nice work." : "No complaints match this filter."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((c) => {
              const s = COMPLAINT_STATUS[c.status];
              return (
                <li key={c.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{c.category}</span>
                      <Badge tone={s.tone}>{s.label}</Badge>
                      <span className="text-xs text-muted">
                        {c.rooms ? `Room ${c.rooms.number}` : "No room"} · {c.tenants?.full_name ?? "Former tenant"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm">{c.description}</p>
                    <p className="mt-1 text-xs text-muted">
                      Raised {timeAgo(c.created_at)}
                      {c.resolved_at && ` · resolved ${formatDate(c.resolved_at)}`}
                      {c.tenants?.phone && (
                        <>
                          {" · "}
                          <a className="text-primary hover:underline" href={`tel:${c.tenants.phone}`}>
                            {c.tenants.phone}
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {NEXT_STEP[c.status].map((step) => (
                      <form key={step.to} action={setComplaintStatus}>
                        <input type="hidden" name="id" value={c.id} />
                        <input type="hidden" name="status" value={step.to} />
                        <SubmitButton size="sm" variant={step.to === "resolved" ? "primary" : "secondary"}>
                          {step.label}
                        </SubmitButton>
                      </form>
                    ))}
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
