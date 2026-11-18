import { Megaphone, Pin, PinOff, Trash2 } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate, timeAgo } from "@/lib/format";
import { Badge, Card, CardHeader, cn, EmptyState, PageHeader } from "@/components/ui";
import { deleteNotice, setPinned } from "./actions";
import { NoticeForm } from "./notice-form";

type Row = {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  expires_at: string | null;
  created_at: string;
  profiles: { full_name: string } | null;
};

export default async function NoticesPage() {
  const session = await requireRole("tenant", "manager", "owner");
  const staff = session.role !== "tenant";
  const supabase = await createClient();
  const { data } = await supabase
    .from("announcements")
    .select("id, title, body, pinned, expires_at, created_at, profiles(full_name)")
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(50);
  const now = new Date().toISOString();
  const all = (data ?? []) as unknown as Row[];
  // tenants only see current notices; staff also see expired ones so they can clean up
  const rows = staff ? all : all.filter((r) => !r.expires_at || r.expires_at > now);

  const list = (
    <Card className="h-fit">
      <CardHeader title={staff ? "Posted notices" : "Notices"} description={rows.length ? `${rows.length} in total` : undefined} />
      {rows.length === 0 ? (
        <EmptyState icon={<Megaphone className="size-6" />} title="No notices">
          {staff ? "Post one to tell every tenant at once." : "Anything the PG announces will show up here."}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => {
            const expired = Boolean(r.expires_at && r.expires_at <= now);
            return (
              <li key={r.id} className={cn("px-4 py-3.5 sm:px-5", expired && "opacity-60")}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">{r.title}</span>
                      {r.pinned && <Badge tone="primary">Pinned</Badge>}
                      {expired && <Badge>Expired</Badge>}
                    </div>
                    {r.body && <p className="mt-1 text-sm whitespace-pre-line text-muted">{r.body}</p>}
                    <p className="mt-1.5 text-xs text-muted">
                      {timeAgo(r.created_at)}
                      {r.profiles ? ` · ${r.profiles.full_name}` : ""}
                      {r.expires_at && !expired ? ` · shows until ${formatDate(r.expires_at, { day: "numeric", month: "short" })}` : ""}
                    </p>
                  </div>
                  {staff && (
                    <div className="flex shrink-0">
                      <form action={setPinned}>
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="pinned" value={String(!r.pinned)} />
                        <button
                          className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-text"
                          aria-label={r.pinned ? `Unpin "${r.title}"` : `Pin "${r.title}"`}
                          title={r.pinned ? "Unpin" : "Pin to the top of tenants' screens"}
                        >
                          {r.pinned ? <PinOff className="size-4" aria-hidden /> : <Pin className="size-4" aria-hidden />}
                        </button>
                      </form>
                      <form action={deleteNotice}>
                        <input type="hidden" name="id" value={r.id} />
                        <button
                          className="grid size-8 place-items-center rounded-md text-muted hover:bg-danger-soft hover:text-danger"
                          aria-label={`Delete "${r.title}"`}
                          title="Delete"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );

  return (
    <>
      <PageHeader title="Notices" description={staff ? "Tell every tenant something at once." : "Announcements from your PG."} />
      {staff ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card className="h-fit">
            <CardHeader title="New notice" description="Tenants get it in the app and by email." />
            <NoticeForm />
          </Card>
          {list}
        </div>
      ) : (
        list
      )}
    </>
  );
}
