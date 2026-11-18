"use client";

import { startTransition, useActionState } from "react";
import { saveMenu, type MenuState } from "./actions";
import { DAYS } from "@/lib/format";
import { Card, Input, Notice } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

type Row = { day_of_week: number; breakfast: string; lunch: string; dinner: string };
const MEALS = ["breakfast", "lunch", "dinner"] as const;

export function MenuEditor({ menu }: { menu: Row[] }) {
  const [state, action, pending] = useActionState<MenuState, FormData>(saveMenu, {});
  const byDay = new Map(menu.map((m) => [m.day_of_week, m]));
  const order = [1, 2, 3, 4, 5, 6, 0]; // Monday first

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <div className="grid gap-3">
        {order.map((d) => (
          <Card key={d} className="p-4">
            <div className="mb-3 text-sm font-semibold">{DAYS[d]}</div>
            <div className="grid gap-3 sm:grid-cols-3">
              {MEALS.map((meal) => (
                <label key={meal} className="block">
                  <span className="mb-1 block text-xs capitalize text-muted">{meal}</span>
                  <Input name={`${meal}_${d}`} defaultValue={byDay.get(d)?.[meal] ?? ""} maxLength={200} />
                </label>
              ))}
            </div>
          </Card>
        ))}
      </div>
      <div className="sticky bottom-20 flex items-center gap-3 md:bottom-4">
        <SubmitButton pending={pending} pendingText="Saving…" className="shadow-lg">
          Save menu
        </SubmitButton>
        {state.ok && <Notice tone="success">Menu saved</Notice>}
        {state.error && <Notice tone="danger">{state.error}</Notice>}
      </div>
    </form>
  );
}
