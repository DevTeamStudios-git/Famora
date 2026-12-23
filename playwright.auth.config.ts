import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";
import { randomUUID } from "node:crypto";
config({ quiet: true });
process.env.FAMORA_FAMILY_ID ??= randomUUID();
// Set FAMORA_E2E_PORT when something else already uses 3100.
const port = process.env.FAMORA_E2E_PORT ?? "3100";
// FAMORA_E2E_BROWSER=firefox or webkit (Safari's engine) runs the same tests there.
const BROWSERS = {
  chromium: devices["Desktop Chrome"],
  firefox: devices["Desktop Firefox"],
  webkit: devices["Desktop Safari"],
};
const browser = (process.env.FAMORA_E2E_BROWSER ?? "chromium") as keyof typeof BROWSERS;
export default defineConfig({
  testDir: "./e2e-auth",
  globalSetup: "./e2e-auth/setup.ts",
  globalTeardown: "./e2e-auth/teardown.ts",
  workers: 1,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: {
    baseURL: `http://localhost:${port}`,
    storageState: "e2e/.auth/state.json",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: browser, use: { ...BROWSERS[browser] } }],
  webServer: {
    command: `pnpm exec next dev --port ${port}`,
    url: `http://localhost:${port}/login`,
    reuseExistingServer: false,
    timeout: 120000,
    env: { FAMORA_E2E: "1", FAMORA_FAMILY_ID: process.env.FAMORA_FAMILY_ID },
  },
});
