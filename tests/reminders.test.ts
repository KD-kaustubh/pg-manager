import { describe, expect, it } from "vitest";
import { planReminders, reminderKind } from "../lib/billing";

const bill = (id: string, due_date: string, profile_id: string | null = "p1") => ({ id, due_date, tenants: { profile_id } });

describe("which reminders go out", () => {
  it("names the stage by days to the due date", () => {
    expect(reminderKind("2026-11-10", "2026-11-05")).toBeNull();
    expect(reminderKind("2026-11-10", "2026-11-07")).toBe("before_due");
    expect(reminderKind("2026-11-10", "2026-11-10")).toBe("due_today");
    expect(reminderKind("2026-11-10", "2026-11-12")).toBe("overdue");
    expect(reminderKind("2026-11-10", "2026-11-15")).toBe("overdue_5");
  });

  it("on the daily run, skips bills far from due and tenants with no login", () => {
    const plan = planReminders([bill("far", "2026-11-30"), bill("soon", "2026-11-12"), bill("nologin", "2026-11-10", null)], "2026-11-10", false);
    expect(plan.map((p) => [p.inv.id, p.kind])).toEqual([["soon", "before_due"]]);
  });

  it("when the owner presses send, reminds every unpaid bill once that day", () => {
    const plan = planReminders([bill("far", "2026-11-30"), bill("late", "2026-11-01")], "2026-11-10", true);
    expect(plan.map((p) => p.kind)).toEqual(["manual_2026-11-10", "manual_2026-11-10"]);
  });
});
