import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * The real src/lib/auth.ts, imported fresh under different environments.
 * Never a real secret: values here are made up for the test.
 */
async function loadAuth(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const k of ["BETTER_AUTH_SECRET", "NEXT_PHASE", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "APPLE_CLIENT_ID", "APPLE_CLIENT_SECRET", "APPLE_KEY_P8", "APPLE_KEY_ID", "APPLE_TEAM_ID", "LINE_CLIENT_ID", "LINE_CLIENT_SECRET"]) {
    vi.stubEnv(k, undefined);
  }
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3100");
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("@/lib/auth");
}

const LONG = "x".repeat(32);

afterEach(() => vi.unstubAllEnvs());

describe("BETTER_AUTH_SECRET guard", () => {
  it("a production server refuses to start without a secret", async () => {
    await expect(loadAuth({ NODE_ENV: "production" })).rejects.toThrow("BETTER_AUTH_SECRET must be set");
  });

  it("a production server refuses a secret shorter than 32 characters", async () => {
    await expect(loadAuth({ NODE_ENV: "production", BETTER_AUTH_SECRET: "x".repeat(31) })).rejects.toThrow("BETTER_AUTH_SECRET must be set");
  });

  it("a production server starts with a 32-character secret", async () => {
    await expect(loadAuth({ NODE_ENV: "production", BETTER_AUTH_SECRET: LONG })).resolves.toHaveProperty("auth");
  });

  it("`next build` (production, no secrets) is let through", async () => {
    await expect(loadAuth({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" })).resolves.toHaveProperty("auth");
  });

  it("another Next phase in production does not bypass the guard", async () => {
    await expect(loadAuth({ NODE_ENV: "production", NEXT_PHASE: "phase-production-server" })).rejects.toThrow("BETTER_AUTH_SECRET must be set");
  });

  it("development runs without a secret", async () => {
    await expect(loadAuth({ NODE_ENV: "development" })).resolves.toHaveProperty("auth");
  });
});

describe("sign-in providers are on only when their keys exist", () => {
  it("none without keys", async () => {
    const { providers } = await loadAuth({});
    expect(providers).toEqual({ google: false, apple: false, line: false });
  });

  it("Google needs both the client id and the secret", async () => {
    expect((await loadAuth({ GOOGLE_CLIENT_ID: "id" })).providers.google).toBe(false);
    expect((await loadAuth({ GOOGLE_CLIENT_SECRET: "s" })).providers.google).toBe(false);
    const both = await loadAuth({ GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" });
    expect(both.providers).toEqual({ google: true, apple: false, line: false });
    expect(Object.keys(both.auth.options.socialProviders ?? {})).toEqual(["google"]);
  });

  it("LINE needs both the channel id and the secret", async () => {
    expect((await loadAuth({ LINE_CLIENT_ID: "id" })).providers.line).toBe(false);
    const both = await loadAuth({ LINE_CLIENT_ID: "id", LINE_CLIENT_SECRET: "s" });
    expect(both.providers.line).toBe(true);
    expect(Object.keys(both.auth.options.socialProviders ?? {})).toEqual(["line"]);
  });

  it("Apple needs the client id and a secret (given, or made from the .p8 key)", async () => {
    expect((await loadAuth({ APPLE_CLIENT_ID: "me.carecash" })).providers.apple).toBe(false);
    expect((await loadAuth({ APPLE_CLIENT_SECRET: "jwt" })).providers.apple).toBe(false);
    expect((await loadAuth({ APPLE_CLIENT_ID: "me.carecash", APPLE_KEY_ID: "K" })).providers.apple).toBe(false);
    expect((await loadAuth({ APPLE_CLIENT_ID: "me.carecash", APPLE_CLIENT_SECRET: "jwt" })).providers.apple).toBe(true);
  });

  it("Apple's secret is made from a .p8 key as an ES256 JWT", async () => {
    const crypto = await import("node:crypto");
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    const p8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n");
    const { providers, auth } = await loadAuth({ APPLE_CLIENT_ID: "me.carecash", APPLE_KEY_P8: p8, APPLE_KEY_ID: "K1", APPLE_TEAM_ID: "T1" });
    expect(providers.apple).toBe(true);
    const secret = (auth.options.socialProviders as { apple: { clientSecret: string } }).apple.clientSecret;
    const [h64, b64, sig] = secret.split(".");
    const [head, body] = [h64, b64].map((p) => JSON.parse(Buffer.from(p, "base64url").toString()));
    const valid = crypto.verify("sha256", Buffer.from(`${h64}.${b64}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
    expect(valid).toBe(true);
    expect(head).toEqual({ alg: "ES256", kid: "K1" });
    expect(body).toMatchObject({ iss: "T1", sub: "me.carecash", aud: "https://appleid.apple.com" });
    expect(body.exp - body.iat).toBeLessThanOrEqual(180 * 86400);
  });
});
