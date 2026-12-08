import { execSync } from "node:child_process";

/** Start every run from the demo seed. Set E2E_SKIP_RESET=1 to keep the current data. */
export default function globalSetup() {
  if (process.env.E2E_SKIP_RESET) return;
  execSync("npx supabase db reset", { stdio: "inherit" });
}
