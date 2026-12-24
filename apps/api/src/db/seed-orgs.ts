// Standalone seed entrypoint for mock organizations:
//   pnpm --filter @healconnect/api db:seed:orgs
import { pool } from "./index";
import { seedOrganizationsStandalone } from "./seed-organizations";

await seedOrganizationsStandalone();
await pool.end();
