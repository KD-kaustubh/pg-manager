"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/** Re-renders the page whenever a bed changes (someone moves in or out). */
export function LiveRefresh() {
  const router = useRouter();
  const [status, setStatus] = useState<"connecting" | "live" | "offline">("connecting");

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let channel: ReturnType<typeof supabase.channel> | undefined;
    let cancelled = false;

    (async () => {
      // Realtime checks RLS as the subscriber, so hand it the user's token before joining;
      // otherwise it joins as anon and every bed change is filtered out.
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data.session) await supabase.realtime.setAuth(data.session.access_token);
      channel = supabase
        .channel("beds-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "beds" }, () => {
          clearTimeout(timer);
          timer = setTimeout(() => router.refresh(), 300); // batch bursts of changes
        })
        .subscribe((s) =>
          setStatus(s === "SUBSCRIBED" ? "live" : s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED" ? "offline" : "connecting"),
        );
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [router]);

  const dot = status === "live" ? "bg-success" : status === "offline" ? "bg-danger" : "bg-warning";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={`relative flex size-2`}>
        {status === "live" && <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />}
        <span className={`relative inline-flex size-2 rounded-full ${dot}`} />
      </span>
      {status === "live" ? "Live" : status === "offline" ? "Not live, refresh the page" : "Connecting"}
    </span>
  );
}
