// End-to-end tests (Prompt 23). They run against the dev servers: API :4000 (DEV_TOOLS=true), web :5173, admin :5174.
// Locally: start the three servers, then `pnpm e2e`. In CI the workflow starts them (see .github/workflows/ci.yml).
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./global-setup.ts",
  fullyParallel: false, // tests share one seeded database
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: process.env.WEB_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.PW_CHROME_PATH
      ? { executablePath: process.env.PW_CHROME_PATH, args: ["--no-sandbox"] }
      : {},
  },
  projects: [{ name: "phone", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 780 } } }],
});
