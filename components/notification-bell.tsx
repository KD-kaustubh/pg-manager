"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/** Bell with an unread count. The count updates live when a new notification arrives. */
export function NotificationBell({ unread, userId, onPanel, live }: { unread: number; userId: string; onPanel?: boolean; live?: boolean }) {
  const router = useRouter();

  // the bell shows in the sidebar and the phone header; only the copy marked `live` listens
  useEffect(() => {
    if (!live) return;
    const supabase = createClient();
    let channel: ReturnType<typeof supabase.channel> | undefined;
    let cancelled = false;
    (async () => {
      // Realtime applies row level security as the subscriber, so give it the user's token first
      const { data } = await supabase.auth.getSession();
      if (cancelled || !data.session) return;
      await supabase.realtime.setAuth(data.session.access_token);
      channel = supabase
        .channel(`notifications-${userId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `profile_id=eq.${userId}` }, () =>
          router.refresh(),
        )
        .subscribe();
    })();
    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [router, userId, live]);

  return (
    <Link
      href="/notifications"
      className={
        onPanel
          ? "relative grid size-11 place-items-center rounded-xl text-panel-muted hover:bg-white/10 hover:text-panel-text"
          : "relative grid size-11 place-items-center rounded-xl text-muted hover:bg-surface-2 hover:text-text"
      }
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
    >
      <Bell className="size-5" aria-hidden />
      {unread > 0 && (
        <span className="tabular absolute -top-0.5 -right-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-fg">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
