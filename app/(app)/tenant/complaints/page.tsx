import { MessageSquareWarning } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getMyTenant } from "@/lib/tenant";
import { COMPLAINT_STATUS, type ComplaintStatus } from "@/lib/constants";
import { formatDate, timeAgo } from "@/lib/format";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { ComplaintForm } from "./complaint-form";

export default async function TenantComplaintsPage() {
  const session = await requireRole("tenant");
  const tenant = await getMyTenant(session.userId);
  const supabase = await createClient();
  const { data } = await supabase
    .from("complaints")
    .select("id, category, description, status, created_at, resolved_at")
    .order("created_at", { ascending: false });
  const complaints = data ?? [];

  return (
    <>
      <PageHeader title="Complaints" description="Report a problem and follow it until it is fixed." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card className="h-fit">
          <CardHeader title="New complaint" />
          {tenant?.status === "left" ? (
            <p className="p-4 text-sm text-muted sm:p-5">You have moved out, so you can&apos;t raise new complaints.</p>
          ) : (
            <ComplaintForm />
          )}
        </Card>

        <Card className="h-fit">
          <CardHeader title="Your complaints" description={`${complaints.length} in total`} />
          {complaints.length === 0 ? (
            <EmptyState icon={<MessageSquareWarning className="size-6" />} title="No complaints so far">
              Anything you report will show up here with its status.
            </EmptyState>
          ) : (
            <ul className="divide-y divide-border">
              {complaints.map((c) => {
                const s = COMPLAINT_STATUS[c.status as ComplaintStatus];
                return (
                  <li key={c.id} className="px-4 py-3 sm:px-5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium">{c.category}</span>
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted">{c.description}</p>
                    <p className="mt-1.5 text-xs text-muted">
                      Raised {timeAgo(c.created_at)}
                      {c.resolved_at && ` · fixed on ${formatDate(c.resolved_at)}`}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
