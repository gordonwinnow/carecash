import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";

const PORT = 3199;
const BASE = `http://localhost:${PORT}`;
// Throwaway data dir and a runtime-generated auth secret: nothing real is ever read or committed.
// Workers re-import this file, so the values are cached in the environment to stay identical.
process.env.E2E_AUTH_SECRET ||= randomBytes(32).toString("hex");
const DATA_DIR = `${process.cwd()}/.e2e-data`;
const OFFLINE = Object.fromEntries(
  ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_DEV_LOG", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_ENDPOINT_URL_S3", "BUCKET_NAME",
   "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "APNS_KEY_P8", "APNS_KEY_ID", "APNS_TEAM_ID", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
   "APPLE_CLIENT_ID", "APPLE_CLIENT_SECRET", "APPLE_KEY_P8", "LINE_CLIENT_ID", "LINE_CLIENT_SECRET", "OWNER_EMAILS"].map((k) => [k, ""]),
);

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
    // Outside services stay off even if a .env.local with real keys exists: Next never overrides a variable that is already set
    env: { ...OFFLINE, DATA_DIR, BETTER_AUTH_SECRET: process.env.E2E_AUTH_SECRET, BETTER_AUTH_URL: BASE, SITE_URL: BASE, NODE_ENV: "production" },
  },
});
