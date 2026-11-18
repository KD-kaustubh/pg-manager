import Link from "next/link";
import { Coffee, Moon, Sun, UtensilsCrossed } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { DAYS } from "@/lib/format";
import { Badge, buttonClass, Card, cn, EmptyState, PageHeader } from "@/components/ui";
import { MenuEditor } from "./menu-editor";

type Row = { day_of_week: number; breakfast: string; lunch: string; dinner: string };

export default async function MenuPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const session = await requireRole("tenant", "manager", "owner");
  const canEdit = session.role !== "tenant";
  const editing = canEdit && (await searchParams).edit === "1";

  const supabase = await createClient();
  const { data } = await supabase.from("food_menu").select("day_of_week, breakfast, lunch, dinner");
  const menu = (data ?? []) as Row[];
  const byDay = new Map(menu.map((m) => [m.day_of_week, m]));

  // Indian time, so "today" is right regardless of the server's timezone
  const today = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" })).getDay();
  const order = Array.from({ length: 7 }, (_, i) => (today + i) % 7);

  const action = canEdit ? (
    editing ? (
      <Link href="/menu" className={buttonClass("secondary")}>
        Done
      </Link>
    ) : (
      <Link href="/menu?edit=1" className={buttonClass("secondary")}>
        Edit menu
      </Link>
    )
  ) : undefined;

  return (
    <>
      <PageHeader title="Food menu" description="This week's breakfast, lunch and dinner." action={action} />

      {editing ? (
        <MenuEditor menu={menu} />
      ) : menu.length === 0 ? (
        <Card>
          <EmptyState icon={<UtensilsCrossed className="size-6" />} title="No menu yet">
            {canEdit ? "Click Edit menu to add this week's meals." : "The manager hasn't added the menu yet."}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {order.map((d, i) => {
            const m = byDay.get(d);
            return (
              <Card key={d} className={cn("p-4", i === 0 && "border-primary ring-1 ring-primary sm:col-span-2 lg:col-span-3")}>
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold">{DAYS[d]}</span>
                  {i === 0 && <Badge tone="primary">Today</Badge>}
                  {i === 1 && <Badge>Tomorrow</Badge>}
                </div>
                <dl className={cn("grid gap-3 text-sm", i === 0 && "sm:grid-cols-3")}>
                  {[
                    { label: "Breakfast", icon: Coffee, value: m?.breakfast },
                    { label: "Lunch", icon: Sun, value: m?.lunch },
                    { label: "Dinner", icon: Moon, value: m?.dinner },
                  ].map(({ label, icon: Icon, value }) => (
                    <div key={label} className="flex gap-2.5">
                      <Icon className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                      <div>
                        <dt className="text-xs text-muted">{label}</dt>
                        <dd className={cn(!value && "text-muted")}>{value || "Not set"}</dd>
                      </div>
                    </div>
                  ))}
                </dl>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
