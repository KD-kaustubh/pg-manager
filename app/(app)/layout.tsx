import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { redirect } from "next/navigation";
import { LogOut, Megaphone } from "lucide-react";
import { getSession } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { BottomNav, SideNav } from "@/components/role-nav";
import { NotificationBell } from "@/components/notification-bell";
import { KolamMark } from "@/components/kolam";

async function signOut() {
  "use server";
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

const ROLE_LABEL = { owner: "Owner", manager: "Manager", tenant: "Tenant" } as const;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const supabase = await createClient();
  const [{ count: unread }, { data: pinned }] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    session.role === "tenant"
      ? supabase
          .from("announcements")
          .select("id, title, body, expires_at")
          .eq("pinned", true)
          .order("created_at", { ascending: false })
          .limit(3)
      : Promise.resolve({ data: [] as { id: string; title: string; body: string; expires_at: string | null }[] }),
  ]);
  const now = new Date().toISOString();
  const banners = (pinned ?? []).filter((a) => !a.expires_at || a.expires_at > now);

  const signOutButton = (onPanel: boolean) => (
    <form action={signOut}>
      <button
        type="submit"
        className={
          onPanel
            ? "flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-panel-muted hover:bg-white/10 hover:text-panel-text"
            : "grid size-11 place-items-center rounded-xl text-panel-muted hover:bg-white/10 hover:text-panel-text"
        }
        aria-label="Sign out"
      >
        <LogOut className="size-4" aria-hidden />
        {onPanel && <span>Sign out</span>}
      </button>
    </form>
  );
  const bell = <NotificationBell unread={unread ?? 0} userId={session.userId} onPanel />;
  const brand = (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-fg">
        <KolamMark className="size-6" />
      </span>
      <div className="min-w-0">
        <div className="font-display truncate text-[15px] font-bold text-panel-text">{session.pgName}</div>
        <div className="truncate text-xs text-panel-muted">PG Manager</div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_1fr]">
      {/* desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-hidden bg-panel p-4 text-panel-text md:flex">
        <div aria-hidden className="kolam-dots pointer-events-none absolute inset-x-0 top-0 h-28 text-white/[0.07]" />
        <div className="relative mb-6 flex items-center justify-between gap-2 px-1 pt-1">
          {brand}
          <NotificationBell unread={unread ?? 0} userId={session.userId} onPanel live />
        </div>
        <SideNav role={session.role} />
        <div className="mt-auto border-t border-white/10 pt-4">
          <div className="mb-2 flex items-center gap-2.5 px-2">
            <span className="font-display grid size-9 shrink-0 place-items-center rounded-full bg-panel-2 text-sm font-bold text-panel-text">
              {session.fullName
                .split(" ")
                .map((w) => w[0])
                .slice(0, 2)
                .join("")}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{session.fullName}</div>
              <div className="text-xs text-panel-muted">{ROLE_LABEL[session.role]}</div>
            </div>
          </div>
          <ThemeToggle withLabel />
          {signOutButton(true)}
        </div>
      </aside>

      {/* mobile top bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between bg-panel px-4 py-2.5 text-panel-text md:hidden">
        {brand}
        <div className="flex shrink-0 items-center">
          {bell}
          <ThemeToggle />
          {signOutButton(false)}
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-28 sm:px-6 md:pt-8 md:pb-12">
        {banners.map((a) => (
          <Link
            key={a.id}
            href="/notices"
            className="mb-4 flex items-start gap-3 rounded-xl border border-primary bg-primary-soft px-4 py-3 text-sm"
          >
            <Megaphone className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0">
              <span className="block font-semibold">{a.title}</span>
              {a.body && <span className="mt-0.5 line-clamp-2 block text-muted">{a.body}</span>}
            </span>
          </Link>
        ))}
        {children}
      </main>
      <BottomNav role={session.role} />
    </div>
  );
}
