import { execSync } from "node:child_process";
import type { Browser, Page } from "@playwright/test";

/** Run SQL as the database owner in the local Supabase container and return the text result. */
export function sql(query: string) {
  return execSync("docker exec -i supabase_db_pg-manager psql -U postgres -tA", { input: query }).toString().trim();
}

/** A fresh signed-in page for one of the demo accounts (all use the seed password). */
export async function login(browser: Browser, email: string, viewport = { width: 1280, height: 900 }): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.goto("/login");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', "password123");
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/(tenant|manager|owner)\//, { timeout: 30_000 });
  return page;
}

/** Collects uncaught page errors so a test can assert there were none. */
export function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}
