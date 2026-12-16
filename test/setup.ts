import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, vi } from "vitest";

/**
 * Runs before each test file: a fresh, empty DATA_DIR in the OS temp folder (never the real .data),
 * and stand-ins for the parts of Next.js that only exist inside a request.
 */
// Tests never talk to outside services, even when run in a shell that holds deployment secrets
for (const k of Object.keys(process.env)) {
  if (/^(AWS_|BUCKET_|VAPID_|APNS_|WHATSAPP_|GOOGLE_|APPLE_|LINE_|BETTER_AUTH_|SITE_URL|OWNER_EMAILS)/.test(k)) delete process.env[k];
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "carecash-test-"));
process.env.DATA_DIR = dir;
delete (globalThis as { __db?: unknown }).__db;

vi.mock("next/headers", async () => {
  const { fake } = await import("./fake");
  return {
    cookies: async () => ({
      get: (name: string) => (fake.cookies.has(name) ? { name, value: fake.cookies.get(name)! } : undefined),
      set: (name: string, value: string) => void fake.cookies.set(name, value),
      delete: (name: string) => void fake.cookies.delete(name),
    }),
    headers: async () => new Headers(),
  };
});

vi.mock("next/navigation", async () => {
  const { Redirect } = await import("./fake");
  return {
    redirect: (to: string) => {
      throw new Redirect(to);
    },
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

afterAll(() => {
  const g = globalThis as { __db?: { close(): void } };
  g.__db?.close();
  delete g.__db;
  fs.rmSync(dir, { recursive: true, force: true });
});
