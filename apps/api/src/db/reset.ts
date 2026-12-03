// Dev only: drop everything and re-run migrations.
import { pool } from "./index";

if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset a production database");
await pool.query("DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;");
await pool.end();
console.warn("Database reset. Now run: pnpm db:migrate && pnpm db:seed");
