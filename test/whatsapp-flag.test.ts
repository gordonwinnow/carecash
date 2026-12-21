import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("WHATSAPP_TOKEN", "");
  vi.stubEnv("WHATSAPP_PHONE_ID", "");
  vi.stubEnv("SITE_URL", "");
  vi.stubEnv("BETTER_AUTH_URL", "");
  vi.stubEnv("NEXT_PHASE", "");
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function enabled(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return (await import("@/lib/whatsapp")).whatsappEnabled;
}

describe("WhatsApp dev log flag in production", () => {
  it("is enabled with the flag on a localhost site", async () => {
    expect(await enabled({ WHATSAPP_DEV_LOG: "1", SITE_URL: "http://localhost:3101" })).toBe(true);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("is enabled with the flag on a 127.0.0.1 auth address when SITE_URL is unset", async () => {
    expect(await enabled({ WHATSAPP_DEV_LOG: "1", BETTER_AUTH_URL: "http://127.0.0.1:3000" })).toBe(true);
  });

  it("is ignored with a real site address, with one warning", async () => {
    expect(await enabled({ WHATSAPP_DEV_LOG: "1", SITE_URL: "https://carecash.me" })).toBe(false);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("is ignored when localhost is only the start of a longer host name", async () => {
    expect(await enabled({ WHATSAPP_DEV_LOG: "1", SITE_URL: "http://localhost.example.com" })).toBe(false);
  });

  it("is off without the flag", async () => {
    expect(await enabled({ SITE_URL: "http://localhost:3101" })).toBe(false);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("stays quiet during the production build", async () => {
    expect(await enabled({ WHATSAPP_DEV_LOG: "1", SITE_URL: "https://carecash.me", NEXT_PHASE: "phase-production-build" })).toBe(false);
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
