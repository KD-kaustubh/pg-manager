import { expect, test } from "@playwright/test";
import { login, sql } from "./helpers";

// Electricity usage alerts: a spike is flagged on save, the owner is told, and a review is kept.
test.describe.configure({ mode: "serial" });

test("a reading far above the room's history raises an alert", async ({ browser }) => {
  const m = await login(browser, "manager@pg.test");
  await m.goto("/manager/usage");
  await expect(m.getByText("Nothing unusual")).toBeVisible();
  await expect(m.locator('svg[role="img"][aria-label^="Room "]')).toHaveCount(6);

  // room 103's November reading: about twice the usual use for one person
  await m.goto("/manager/meter-readings?month=2026-11");
  const row = m.locator("form", { has: m.getByText("Room 103") }).first();
  await row.locator('input[name="curr_reading"]').fill("1560");
  await row.getByRole("button", { name: /Save|Update/ }).click();
  await expect(row.getByRole("status")).toContainText("392 units when about 180");

  expect(sql(`select count(*) from usage_alerts a join rooms r on r.id = a.room_id
               where r.number = '103' and a.month = '2026-11-01' and a.status = 'open'`)).toBe("1");
  expect(sql(`select count(*) from notifications n join profiles p on p.id = n.profile_id
               where p.role = 'owner' and n.title like 'Room 103 used 392 units%'`)).toBe("1");

  // a normal reading for another room is not flagged
  const row104 = m.locator("form", { has: m.getByText("Room 104") }).first();
  await row104.locator('input[name="curr_reading"]').fill("1030");
  await row104.getByRole("button", { name: /Save|Update/ }).click();
  await expect(row104.getByRole("status")).toHaveCount(0);
  await expect.poll(() => sql(`select count(*) from meter_readings mr join rooms r on r.id = mr.room_id where r.number = '104' and mr.month = '2026-11-01'`)).toBe("1");
  expect(sql("select count(*) from usage_alerts")).toBe("1");
});

test("the owner reviews the alert and the verdict survives a recheck", async ({ browser }) => {
  const o = await login(browser, "owner@pg.test");
  await o.goto("/manager/usage");
  await expect(o.locator("main")).toContainText("392 units used, about 180 expected");
  await o.getByRole("button", { name: "Real problem" }).click();
  await expect(o.getByText("Reviewed")).toBeVisible();
  expect(sql("select status || '|' || (feedback_by = '00000000-0000-0000-0000-0000000000a1') from usage_alerts")).toBe("real|true");

  await o.getByRole("button", { name: /Check all readings/ }).click();
  await expect(o.getByText(/Checked\./)).toBeVisible();
  expect(sql("select status from usage_alerts")).toBe("real");
});
