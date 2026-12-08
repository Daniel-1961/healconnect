import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Workspace packages are source code: never pre-bundle them, so edits show up at once in dev
  // Their libraries are pre-bundled at startup; otherwise Vite finds them on the first page load and
  // reloads the page (seen in CI, where it interrupted the first e2e test).
  optimizeDeps: {
    exclude: ["@healconnect/shared", "@healconnect/ui"],
    include: [
      "@healconnect/ui > clsx",
      "@healconnect/ui > tailwind-merge",
      "@healconnect/ui > class-variance-authority",
      "@healconnect/ui > @radix-ui/react-slot",
      "@healconnect/ui > @radix-ui/react-checkbox",
      "@healconnect/ui > @radix-ui/react-radio-group",
      "@healconnect/ui > @radix-ui/react-switch",
      "@healconnect/ui > @radix-ui/react-dialog",
      "@healconnect/ui > @radix-ui/react-tabs",
      "@healconnect/ui > @radix-ui/react-toast",
    ],
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:4000",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
      },
      "/socket.io": { target: "http://localhost:4000", ws: true },
    },
  },
  build: {
    target: "es2019",
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        // Keep the first load small for 3G: vendor split, pages are lazy-loaded
        manualChunks: {
          react: ["react", "react-dom", "react-router-dom"],
          query: ["@tanstack/react-query"],
          i18n: ["i18next", "react-i18next"],
        },
      },
    },
  },
  test: { environment: "jsdom", globals: true },
});
