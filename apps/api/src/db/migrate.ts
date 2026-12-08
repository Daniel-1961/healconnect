// Runs SQL migrations in ./drizzle. Safe to run on every deploy.
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./index";

// MIGRATIONS_DIR is set in the Docker image (the bundled file lives in dist/)
await migrate(db, {
  migrationsFolder: process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL("../../drizzle", import.meta.url)),
});
console.warn("Migrations applied");
await pool.end();
