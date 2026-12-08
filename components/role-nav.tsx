"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BedDouble,
  CalendarCheck,
  DoorOpen,
  Ellipsis,
  Gauge,
  IndianRupee,
  LogOut,
  Megaphone,
  MessageSquareWarning,
  ReceiptText,
  Settings,
  UtensilsCrossed,
  Users,
  Wallet,
  MessagesSquare,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/components/ui";
import type { Role } from "@/lib/auth";

// `primary` items sit in the phone bottom bar; the rest are reached through "More".
export type NavItem = { href: string; label: string; icon: LucideIcon; primary?: boolean };

const I = {
  rent: { href: "/tenant/rent", label: "Rent", icon: Wallet },
  electricity: { href: "/tenant/electricity", label: "Electricity", icon: Zap },
  myComplaints: { href: "/tenant/complaints", label: "Complaints", icon: MessageSquareWarning },
  moveOut: { href: "/tenant/move-out", label: "Move out", icon: LogOut },
  menu: { href: "/menu", label: "Menu", icon: UtensilsCrossed },
  notices: { href: "/notices", label: "Notices", icon: Megaphone },
  readings: { href: "/manager/meter-readings", label: "Readings", icon: Gauge },
  usage: { href: "/manager/usage", label: "Usage", icon: Zap },
  assistant: { href: "/manager/assistant", label: "Ask", icon: MessagesSquare },
  tenants: { href: "/manager/tenants", label: "Tenants", icon: Users },
  complaints: { href: "/manager/complaints", label: "Complaints", icon: MessageSquareWarning },
  bookings: { href: "/manager/bookings", label: "Bookings", icon: CalendarCheck },
  expenses: { href: "/manager/expenses", label: "Expenses", icon: ReceiptText },
  accounts: { href: "/owner/accounts", label: "Accounts", icon: IndianRupee },
  vacancies: { href: "/owner/vacancies", label: "Vacancies", icon: BedDouble },
  rooms: { href: "/owner/rooms", label: "Rooms", icon: DoorOpen },
  settings: { href: "/owner/settings", label: "Settings", icon: Settings },
} satisfies Record<string, NavItem>;

const p = (item: NavItem): NavItem => ({ ...item, primary: true });

export const NAV: Record<Role, NavItem[]> = {
  tenant: [p(I.rent), p(I.electricity), p(I.myComplaints), p(I.menu), I.notices, I.moveOut],
  manager: [p(I.readings), p(I.tenants), p(I.complaints), p(I.bookings), I.usage, I.assistant, I.expenses, I.menu, I.notices],
  owner: [
    p(I.accounts),
    p(I.vacancies),
    I.rooms,
    p(I.readings),
    I.usage,
    I.assistant,
    p(I.tenants),
    I.complaints,
    I.bookings,
    I.expenses,
    I.menu,
    I.notices,
    I.settings,
  ],
};

function useActive() {
  const path = usePathname();
  return (href: string) => path === href || path.startsWith(href + "/");
}

export function SideNav({ role }: { role: Role }) {
  const isActive = useActive();
  return (
    <nav className="flex flex-col gap-1 overflow-y-auto">
      {NAV[role].map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(href) ? "page" : undefined}
          className={cn(
            "relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
            isActive(href) ? "bg-white/12 text-panel-text" : "text-panel-muted hover:bg-white/8 hover:text-panel-text",
          )}
        >
          {isActive(href) && <span aria-hidden className="absolute top-2 bottom-2 left-0 w-1 rounded-full bg-accent" />}
          <Icon className={cn("size-4", isActive(href) && "text-accent")} aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function BottomNav({ role }: { role: Role }) {
  const isActive = useActive();
  const primary = NAV[role].filter((i) => i.primary);
  const rest = NAV[role].filter((i) => !i.primary);
  const moreActive = isActive("/more") || rest.some((i) => isActive(i.href));
  const items: (NavItem & { active: boolean })[] = [
    ...primary.map((i) => ({ ...i, active: isActive(i.href) })),
    ...(rest.length ? [{ href: "/more", label: "More", icon: Ellipsis, active: moreActive }] : []),
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 grid border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map(({ href, label, icon: Icon, active }) => (
        <Link
          key={href}
          href={href}
          aria-current={active ? "page" : undefined}
          className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] font-semibold", active ? "text-primary" : "text-muted")}
        >
          <span className={cn("grid h-7 w-12 place-items-center rounded-full transition-colors", active && "bg-primary-soft")}>
            <Icon className="size-5" aria-hidden />
          </span>
          <span className="truncate">{label}</span>
        </Link>
      ))}
    </nav>
  );
}

/** The "More" page on phones: every screen that is not in the bottom bar. */
export function MoreList({ role }: { role: Role }) {
  const rest = NAV[role].filter((i) => !i.primary);
  return (
    <ul className="divide-y divide-border">
      {rest.map(({ href, label, icon: Icon }) => (
        <li key={href}>
          <Link href={href} className="flex items-center gap-3 px-4 py-3.5 text-sm font-medium hover:bg-surface-2">
            <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary">
              <Icon className="size-4" aria-hidden />
            </span>
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
