import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/metrics/route";

// The numbers themselves are not under test here, only who may read them
vi.mock("@/lib/metrics", () => ({ metrics: () => ({ users: 0 }) }));

const LONG = "m".repeat(40);
const OTHER = "f".repeat(40);

const call = (token?: string) =>
  GET(new Request("https://carecash.me/api/metrics", { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } }));

afterEach(() => vi.unstubAllEnvs());

describe("/api/metrics: its own token", () => {
  it("is off when no token is set", async () => {
    vi.stubEnv("METRICS_TOKEN", "");
    expect((await call(LONG)).status).toBe(401);
  });

  it("is off when METRICS_TOKEN is shorter than 32 characters", async () => {
    vi.stubEnv("METRICS_TOKEN", "short-token");
    expect((await call("short-token")).status).toBe(401);
  });

  it("answers with JSON for the right token", async () => {
    vi.stubEnv("METRICS_TOKEN", LONG);
    const res = await call(LONG);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(typeof (await res.json())).toBe("object");
  });

  it("refuses a wrong token", async () => {
    vi.stubEnv("METRICS_TOKEN", LONG);
    expect((await call(OTHER)).status).toBe(401);
    expect((await call()).status).toBe(401);
  });

  it("does not accept FEEDBACK_TOKEN when METRICS_TOKEN is unset", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", OTHER);
    vi.stubEnv("METRICS_TOKEN", "");
    expect((await call(OTHER)).status).toBe(401);
  });

  it("does not accept FEEDBACK_TOKEN when METRICS_TOKEN is also set", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", OTHER);
    vi.stubEnv("METRICS_TOKEN", LONG);
    expect((await call(OTHER)).status).toBe(401);
  });
});
