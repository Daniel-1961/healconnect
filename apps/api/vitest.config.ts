import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/env.ts"],
    fileParallelism: false, // tests share one database
    testTimeout: 20000,
    hookTimeout: 30000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "src/**/*.test.ts",
        "src/db/schema.ts",
        "src/db/seed.ts",
        "src/db/reset.ts",
        "src/db/migrate.ts",
        "src/index.ts",
        "src/worker.ts",
      ],
      reporter: ["text-summary", "json-summary", "html"],
      // CI fails if coverage drops below these
      thresholds: { lines: 75, functions: 75, branches: 65, statements: 75 },
    },
  },
});
