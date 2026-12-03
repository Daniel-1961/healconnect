// Runs SQL migrations in ./drizzle. Safe to run on every deploy.
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./index";

await migrate(db, { migrationsFolder: new URL("../../drizzle", import.meta.url).pathname });
console.warn("Migrations applied");
await pool.end();
