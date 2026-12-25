import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { isNativeApp } from "@/lib/native";

const UA = {
  app: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  safari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  facebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0]",
  instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0",
  line: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0.0",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36",
  desktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
};

const visit = (url: string, headers: Record<string, string> = {}) => {
  const u = new URL(url);
  return proxy(new NextRequest(url, { headers: { host: u.host, "user-agent": UA.safari, ...headers } }));
};
const isPassThrough = (res: Response) => res.headers.get("x-middleware-next") === "1";

afterEach(() => vi.unstubAllEnvs());

describe("isNativeApp: the iPhone app's web view", () => {
  it.each([["the iPhone app", UA.app], ["the iPad app", UA.ipad]])("is true for %s", (_n, ua) => {
    expect(isNativeApp(ua)).toBe(true);
  });

  it.each([
    ["Safari", UA.safari],
    ["Facebook's in-app browser", UA.facebook],
    ["Instagram's in-app browser", UA.instagram],
    ["LINE's in-app browser", UA.line],
    ["Android", UA.android],
    ["a desktop browser", UA.desktop],
    ["no user agent", ""],
  ])("is false for %s", (_n, ua) => {
    expect(isNativeApp(ua)).toBe(false);
  });
});

describe("proxy: one address for everyone", () => {
  it("does nothing to the host while SITE_URL is unset", () => {
    expect(isPassThrough(visit("https://carecash.fly.dev/home"))).toBe(true);
    expect(isPassThrough(visit("https://www.carecash.me/home"))).toBe(true);
  });

  it("moves www to the bare address, keeping the path and query", () => {
    vi.stubEnv("SITE_URL", "https://carecash.me");
    const res = visit("https://www.carecash.me/join/abcdef123456?ref=flyer");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://carecash.me/join/abcdef123456?ref=flyer");
  });

  it("moves browsers off the old address", () => {
    vi.stubEnv("SITE_URL", "https://carecash.me");
    for (const ua of [UA.safari, UA.facebook, UA.instagram, UA.line, UA.android]) {
      const res = visit("https://carecash.fly.dev/sign-in?next=%2Fhome", { "user-agent": ua });
      expect(res.status).toBe(308);
      expect(res.headers.get("location")).toBe("https://carecash.me/sign-in?next=%2Fhome");
    }
  });

  it("leaves the iPhone app on the old address", () => {
    vi.stubEnv("SITE_URL", "https://carecash.me");
    expect(isPassThrough(visit("https://carecash.fly.dev/home", { "user-agent": UA.app }))).toBe(true);
  });

  it("does not loop when SITE_URL is the old address", () => {
    vi.stubEnv("SITE_URL", "https://carecash.fly.dev");
    expect(isPassThrough(visit("https://carecash.fly.dev/home"))).toBe(true);
  });

  it("leaves the site's own address alone", () => {
    vi.stubEnv("SITE_URL", "https://carecash.me");
    expect(isPassThrough(visit("https://carecash.me/home"))).toBe(true);
  });
});

describe("proxy: remembering an invite link", () => {
  it("keeps the invite code for a day", () => {
    const c = visit("https://carecash.me/join/abcdef123456").cookies.get("cc_join");
    expect(c).toMatchObject({ value: "abcdef123456", maxAge: 24 * 3600, path: "/", httpOnly: true, secure: true, sameSite: "lax" });
  });

  it("is not Secure on plain http", () => {
    expect(visit("http://localhost:3100/join/abcdef123456").cookies.get("cc_join")?.secure).toBe(false);
  });

  it.each([
    ["too short", "/join/abc123"],
    ["too long", "/join/abcdef1234567"],
    ["capital letters", "/join/ABCDEF123456"],
    ["a longer path", "/join/abcdef123456/x"],
    ["another page", "/home"],
  ])("keeps nothing for %s", (_n, path) => {
    expect(visit(`https://carecash.me${path}`).cookies.get("cc_join")).toBeUndefined();
  });
});

describe("proxy: language and first-touch source", () => {
  it("keeps a known language for a year", () => {
    expect(visit("https://carecash.me/?lang=id").cookies.get("lang")).toMatchObject({ value: "id", maxAge: 365 * 24 * 3600 });
  });

  it("ignores an unknown language", () => {
    expect(visit("https://carecash.me/?lang=xx").cookies.get("lang")).toBeUndefined();
    expect(visit("https://carecash.me/?lang=en;x").cookies.get("lang")).toBeUndefined();
  });

  it("keeps ?ref= in lower case for 90 days", () => {
    expect(visit("https://carecash.me/?ref=Broker-7").cookies.get("cc_ref")).toMatchObject({ value: "broker-7", maxAge: 90 * 24 * 3600, httpOnly: true });
  });

  it("falls back to utm_source and adds the campaign", () => {
    expect(visit("https://carecash.me/?utm_source=FB&utm_campaign=Spring").cookies.get("cc_ref")?.value).toBe("fb:spring");
  });

  it("a campaign alone is not a source", () => {
    expect(visit("https://carecash.me/?utm_campaign=spring").cookies.get("cc_ref")).toBeUndefined();
  });

  it.each([["odd characters", "a%20b%3Cc"], ["more than 60 characters", "x".repeat(61)]])("ignores a ref with %s", (_n, ref) => {
    expect(visit(`https://carecash.me/?ref=${ref}`).cookies.get("cc_ref")).toBeUndefined();
  });

  it("does not replace the first source", () => {
    expect(visit("https://carecash.me/?ref=second", { cookie: "cc_ref=first" }).cookies.get("cc_ref")).toBeUndefined();
  });
});
