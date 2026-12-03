// Fresh, known data for every run: re-seed the development database.
import { execSync } from "node:child_process";

export default function globalSetup() {
  execSync("pnpm --filter @healconnect/api db:seed", {
    stdio: "inherit",
    cwd: new URL("..", import.meta.url).pathname,
  });
}
