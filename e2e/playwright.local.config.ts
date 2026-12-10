// Run e2e tests against the data already in your local database, without re-seeding it first
// (the main config re-seeds, which wipes local data). Usage:
//   WEB_URL=http://localhost:5175 pnpm exec playwright test -c e2e/playwright.local.config.ts <spec>
import base from "./playwright.config";

export default { ...base, globalSetup: undefined };
