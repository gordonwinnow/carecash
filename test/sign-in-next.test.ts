import { describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { safeNext } from "@/lib/site";
import { GET as finish } from "@/app/api/native/finish/route";
import { GET as redeem } from "@/app/api/native/redeem/route";

describe("safeNext: the return path after sign-in", () => {
  it.each(["/home", "/join/abc123", "/home?tab=money&x=1", "/a/b#top"])("keeps the plain site path %s", (p) => {
    expect(safeNext(p)).toBe(p);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["empty", ""],
    ["no leading slash", "home"],
    ["double slash", "//x"],
    ["backslash", "/\\x"],
    ["backslash later in the path", "/a\\b"],
    ["tab", "/a\tb"],
    ["newline", "/a\nb"],
    ["NUL", "/a\u0000b"],
    ["DEL", "/a\u007fb"],
    ["absolute https URL", "https://example.com/x"],
  ] as const)("falls back to /home for %s", (_name, v) => {
    expect(safeNext(v)).toBe("/home");
  });
});

describe("native sign-in routes: the return path", () => {
  const cookie = "better-auth.session_token=abc";

  it("finish: a plain path is passed on in the app link", async () => {
    const res = await finish(new Request("https://carecash.me/api/native/finish?next=%2Fjoin%2Fabc123", { headers: { cookie } }));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^carecash:\/\/auth\?code=[\w-]+&next=%2Fjoin%2Fabc123$/);
  });

  it.each(["//x", "https://example.com", "/a%5Cb", "/a%0Ab", "home"])("finish: next=%s comes out as /home", async (n) => {
    const res = await finish(new Request(`https://carecash.me/api/native/finish?next=${n}`, { headers: { cookie } }));
    expect(res.headers.get("location")).toMatch(/&next=%2Fhome$/);
  });

  function code() {
    const c = crypto.randomBytes(16).toString("base64url");
    db.prepare("insert into native_code (code, cookies, expires_at) values (?, ?, ?)").run(c, JSON.stringify([cookie]), Date.now() + 60_000);
    return c;
  }

  it("redeem: a valid code with a plain path goes there", async () => {
    const res = await redeem(new Request(`https://carecash.me/api/native/redeem?code=${code()}&next=%2Fjoin%2Fabc123`));
    expect(res.headers.get("location")).toBe("/join/abc123");
    expect(res.headers.get("set-cookie")).toContain(cookie);
  });

  it.each(["//x", "https://example.com", "/a%5Cb", "/a%0Ab", "home"])("redeem: a valid code with next=%s goes to /home", async (n) => {
    const res = await redeem(new Request(`https://carecash.me/api/native/redeem?code=${code()}&next=${n}`));
    expect(res.headers.get("location")).toBe("/home");
  });

  it("redeem: an unknown code goes to /sign-in", async () => {
    const res = await redeem(new Request("https://carecash.me/api/native/redeem?code=nope&next=%2Fhome"));
    expect(res.headers.get("location")).toBe("/sign-in");
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
