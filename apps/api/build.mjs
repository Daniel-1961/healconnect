// Production build (Prompt 25): bundle the API, the worker, the migrator and the dev seed into dist/.
// Workspace packages (@healconnect/*, TypeScript source) are bundled; npm packages stay in node_modules
// so files they read at runtime (PDF fonts, pdfkit data) keep working.
import { build } from "esbuild";

const externalNpm = {
  name: "external-npm",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.path.startsWith("@healconnect/")) return undefined; // bundle workspace code
      if (args.path.startsWith("node:")) return { external: true };
      return { path: args.path, external: true };
    });
  },
};

await build({
  entryPoints: { index: "src/index.ts", worker: "src/worker.ts", migrate: "src/db/migrate.ts", seed: "src/db/seed.ts", "encrypt-existing-text": "scripts/encrypt-existing-text.ts" },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  plugins: [externalNpm],
  // Some code uses require.resolve (PDF fonts): provide require in ESM output
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
  logLevel: "info",
});
