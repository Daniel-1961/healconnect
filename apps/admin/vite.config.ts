import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Workspace packages are source code: never pre-bundle them, so edits show up at once in dev
  optimizeDeps: { exclude: ["@healconnect/shared", "@healconnect/ui"] },
  server: {
    port: 5174,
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
