// Fresh, known data for every run: re-seed the development database.
import { fileURLToPath } from "node:url";
import { execSync } from "node:child_process";

export default function globalSetup() {
  execSync("pnpm --filter @healconnect/api db:seed", {
    stdio: "inherit",
    cwd: fileURLToPath(new URL("..", import.meta.url)),
  });
}
