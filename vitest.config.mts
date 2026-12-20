import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // Next.js ships `server-only` inside its own bundle; outside Next it is an empty marker
      "server-only": path.resolve(import.meta.dirname, "test/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    // Every test file runs in its own process with its own temporary DATA_DIR (see test/setup.ts)
    pool: "forks",
    isolate: true,
  },
});
