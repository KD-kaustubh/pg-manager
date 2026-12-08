import { defineConfig, devices } from "@playwright/test";

// Browser tests against a running app and the local Supabase stack.
// Locally: `npx supabase start`, `npm run build`, then `npx playwright test` (the server starts itself).
// The tests change data, so they run one at a time and the database is reset first.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  globalSetup: "./e2e/global-setup.ts",
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npx next start -p 3100",
        url: "http://localhost:3100/login",
        reuseExistingServer: true,
        timeout: 120_000,
        // a test-only secret, so signed Razorpay webhooks can be sent from the tests
        env: { RAZORPAY_WEBHOOK_SECRET: "e2e-webhook-secret" },
      },
});
