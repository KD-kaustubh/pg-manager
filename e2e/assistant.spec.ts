import { expect, test } from "@playwright/test";
import { login, sql } from "./helpers";

// Calls the real AI provider, so it runs only when asked: E2E_AI=1 npx playwright test e2e/assistant.spec.ts
test.skip(!process.env.E2E_AI, "set E2E_AI=1 to run the assistant against a real AI provider");

test("the assistant answers from the PG's own data and says which data it checked", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await login(browser, "owner@pg.test");
  await page.goto("/manager/assistant");
  await page.getByRole("button", { name: "Which beds are free?" }).click();
  const answer = page.locator("p", { hasText: "Checked:" }).first();
  await expect(answer).toContainText("beds", { timeout: 120_000 });

  const free = sql(`select count(*) from beds where tenant_id is null`);
  const reply = await page.locator(".whitespace-pre-wrap").last().textContent();
  // the model may give the count or list every bed; either way it must match the database
  const listed = reply?.match(/Room \d+/g)?.length ?? 0;
  expect(new RegExp(`\\b${free}\\b`).test(reply ?? "") || listed === Number(free)).toBe(true);
  await expect(page.getByText(/questions left today/)).toContainText("29");

  // a follow-up uses the conversation so far
  await page.fill("#question", "And who hasn't paid this month?");
  await page.getByRole("button", { name: "Ask" }).click();
  await expect(page.locator("p", { hasText: "Checked:" }).nth(1)).toContainText("unpaid bills", { timeout: 120_000 });
});
