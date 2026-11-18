import Link from "next/link";
import { redirect } from "next/navigation";
import { Bell, CalendarCheck, IndianRupee, LogOut, Megaphone, MessageSquareWarning, type LucideIcon } from "lucide-react";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { timeAgo } from "@/lib/format";
import { Card, cn, EmptyState, PageHeader } from "@/components/ui";
import { MarkRead } from "./mark-read";

const ICONS: Record<string, LucideIcon> = {
  rent: IndianRupee,
  payment: IndianRupee,
  deposit: IndianRupee,
  notice: Megaphone,
  complaint: MessageSquareWarning,
  booking: CalendarCheck,
  move_out: LogOut,
};

export default async function NotificationsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .select("id, kind, title, body, link, read_at, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  const rows = data ?? [];
  const unread = rows.filter((r) => !r.read_at).length;

  return (
    <>
      <PageHeader title="Notifications" description={unread ? `${unread} new` : "You're all caught up."} />
      {unread > 0 && <MarkRead />}
      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState icon={<Bell className="size-6" />} title="Nothing yet">
            Rent reminders, notices and updates will show up here.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((n) => {
              const Icon = ICONS[n.kind] ?? Bell;
              const inner = (
                <div className={cn("flex gap-3 px-4 py-3.5 sm:px-5", !n.read_at && "bg-primary-soft/50")}>
                  <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium">
                      {n.title}
                      {!n.read_at && <span className="sr-only"> (new)</span>}
                    </div>
                    {n.body && <p className="mt-0.5 text-sm text-muted">{n.body}</p>}
                    <p className="mt-1 text-xs text-muted">{timeAgo(n.created_at)}</p>
                  </div>
                </div>
              );
              return (
                <li key={n.id}>
                  {n.link ? (
                    <Link href={n.link} className="block hover:bg-surface-2">
                      {inner}
                    </Link>
                  ) : (
                    inner
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
