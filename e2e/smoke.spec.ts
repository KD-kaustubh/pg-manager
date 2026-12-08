import { expect, test } from "@playwright/test";
import { login, trackErrors } from "./helpers";

// Every main screen of each role opens without errors.
const SCREENS: Record<string, string[]> = {
  "tenant2@pg.test": ["/tenant/rent", "/tenant/electricity", "/tenant/complaints", "/tenant/move-out", "/menu", "/notices"],
  "manager@pg.test": ["/manager/meter-readings", "/manager/tenants", "/manager/usage", "/manager/assistant", "/manager/complaints", "/manager/bookings", "/manager/expenses"],
  "owner@pg.test": ["/owner/accounts", "/owner/vacancies", "/owner/rooms", "/owner/settings"],
};

for (const [email, paths] of Object.entries(SCREENS)) {
  test(`${email.split("@")[0]} screens open`, async ({ browser }) => {
    const page = await login(browser, email);
    const errors = trackErrors(page);
    for (const path of paths) {
      const res = await page.goto(path);
      expect(res?.status(), path).toBeLessThan(400);
      await expect(page.locator("main"), path).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}

test("public listing opens without signing in", async ({ page }) => {
  await page.goto("/p/sunrise-pg-velachery");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Sunrise");
  await expect(page.getByText("Book a visit").first()).toBeVisible();
});

test("tenants are kept out of staff screens", async ({ browser }) => {
  const page = await login(browser, "tenant3@pg.test");
  await page.goto("/manager/usage");
  await expect(page).not.toHaveURL(/\/manager\/usage/);
  await page.goto("/manager/assistant");
  await expect(page).not.toHaveURL(/\/manager\/assistant/);
});
