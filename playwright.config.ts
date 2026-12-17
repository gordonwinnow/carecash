import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";

const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
// Throwaway data dir and a runtime-generated auth secret: nothing real is ever read or committed.
// Workers re-import this file, so the values are cached in the environment to stay identical.
process.env.E2E_AUTH_SECRET ||= randomBytes(32).toString("hex");
const DATA_DIR = `${process.cwd()}/.e2e-data`;

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 30_000,
  use: { baseURL: BASE, channel: "chrome", locale: "en-US", trace: "retain-on-failure" },
  webServer: {
    // Fresh DB every run. The schema is created once up front (the app's own migrations) so that
    // Next's parallel build workers do not race to migrate the same empty file. Then build and serve.
    command: [
      `rm -rf "${DATA_DIR}" && mkdir -p "${DATA_DIR}"`,
      `node --no-warnings --experimental-strip-types -e 'import("./src/lib/db.ts").then((m) => m.db.prepare("select 1").get())'`,
      "npm run build",
      `npx next start -p ${PORT}`,
    ].join(" && "),
    url: BASE,
    timeout: 300_000,
    reuseExistingServer: false,
    env: { DATA_DIR, BETTER_AUTH_SECRET: process.env.E2E_AUTH_SECRET, BETTER_AUTH_URL: BASE, SITE_URL: BASE, NODE_ENV: "production" },
  },
});
