import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { GET as finish } from "@/app/api/native/finish/route";
import { GET as redeem } from "@/app/api/native/redeem/route";
import { timeAt } from "./fake";
import { count } from "./seed";

const SITE = "https://carecash.me";
const TOKEN = "better-auth.session_token=abc.def";
const DATA = "better-auth.session_data=xyz";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
  db.prepare("delete from native_code").run();
});
afterEach(() => vi.useRealTimers());

const finishWith = (cookie?: string, base = SITE) =>
  finish(new Request(`${base}/api/native/finish?next=%2Fhome`, { headers: cookie === undefined ? {} : { cookie } }));
const redeemWith = (query: string, base = SITE) => redeem(new Request(`${base}/api/native/redeem${query}`));

/** Signs in "in Safari" and returns the one-time code from the app link. */
async function codeFor(cookie = TOKEN) {
  const res = await finishWith(cookie);
  return new URL(res.headers.get("location")!).searchParams.get("code")!;
}
const stored = (code: string) =>
  db.prepare("select cookies, expires_at from native_code where code = ?").get(code) as { cookies: string; expires_at: number } | undefined;

function expectRefused(res: Response) {
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("/sign-in");
  expect(res.headers.getSetCookie()).toEqual([]);
}

describe("finish: after sign-in in Safari", () => {
  it("without any cookie it says sign-in did not finish and stores nothing", async () => {
    const res = await finishWith();
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
    expect(count("native_code")).toBe(0);
  });

  it("with only other cookies it stores nothing", async () => {
    const res = await finishWith("fid=abc; lang=en; cc_ref=flyer; session_token=x");
    expect(res.status).toBe(400);
    expect(count("native_code")).toBe(0);
  });

  it("keeps only the session cookies, not the others", async () => {
    const code = await codeFor(`fid=abc; ${TOKEN}; lang=en; ${DATA}`);
    expect(JSON.parse(stored(code)!.cookies)).toEqual([TOKEN, DATA]);
  });

  it("accepts the __Secure- session cookie", async () => {
    const code = await codeFor("__Secure-better-auth.session_token=s1");
    expect(JSON.parse(stored(code)!.cookies)).toEqual(["__Secure-better-auth.session_token=s1"]);
  });

  it("gives a long code that is different every time", async () => {
    const a = await codeFor();
    const b = await codeFor();
    expect(a).toMatch(/^[\w-]{43}$/);
    expect(b).not.toBe(a);
  });

  it("the code lasts two minutes", async () => {
    const code = await codeFor();
    expect(stored(code)!.expires_at - Date.now()).toBe(2 * 60_000);
  });

  it("clears out codes that have run out", async () => {
    const old = await codeFor();
    timeAt("2026-12-10T12:05:00+08:00");
    await codeFor();
    expect(stored(old)).toBeUndefined();
    expect(count("native_code")).toBe(1);
  });
});

describe("redeem: in the app", () => {
  it("a fresh code sets the session cookies for half a year", async () => {
    const code = await codeFor(`${TOKEN}; ${DATA}`);
    const res = await redeemWith(`?code=${code}&next=%2Fhome`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/home");
    expect(res.headers.getSetCookie()).toEqual([
      `${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${180 * 86400}; Secure`,
      `${DATA}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${180 * 86400}; Secure`,
    ]);
  });

  it("leaves out Secure on plain http (local runs)", async () => {
    const code = await codeFor();
    const res = await redeemWith(`?code=${code}`, "http://localhost:3100");
    expect(res.headers.getSetCookie()[0]).not.toContain("Secure");
  });

  it("a code works once", async () => {
    const code = await codeFor();
    expect((await redeemWith(`?code=${code}`)).headers.getSetCookie()).toHaveLength(1);
    expectRefused(await redeemWith(`?code=${code}`));
    expect(stored(code)).toBeUndefined();
  });

  it("a code still works just before two minutes", async () => {
    const code = await codeFor();
    timeAt("2026-12-10T12:01:59.999+08:00");
    expect((await redeemWith(`?code=${code}`)).headers.getSetCookie()).toHaveLength(1);
  });

  it("a code is refused at two minutes, and is used up by the try", async () => {
    const code = await codeFor();
    timeAt("2026-12-10T12:02:00+08:00");
    expectRefused(await redeemWith(`?code=${code}`));
    expect(stored(code)).toBeUndefined();
  });

  it("an expired code ignores next and goes to sign-in", async () => {
    const code = await codeFor();
    timeAt("2026-12-10T13:00:00+08:00");
    expectRefused(await redeemWith(`?code=${code}&next=%2Fjoin%2Fabc123`));
  });

  it.each([
    ["no code", ""],
    ["an empty code", "?code="],
    ["an unknown code", "?code=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
    ["quotes and spaces", "?code=%27%20or%201%3D1%20--"],
    ["a very long code", `?code=${"x".repeat(5000)}`],
  ])("%s is refused and sets no cookie", async (_name, query) => {
    expectRefused(await redeemWith(query));
  });

  it("part of a real code is refused, and the real code still works after", async () => {
    const code = await codeFor();
    expectRefused(await redeemWith(`?code=${code.slice(0, 20)}`));
    expectRefused(await redeemWith(`?code=${code}x`));
    expect((await redeemWith(`?code=${code}`)).headers.getSetCookie()).toHaveLength(1);
  });

  it("a refused try leaves other people's codes alone", async () => {
    const mine = await codeFor();
    expectRefused(await redeemWith("?code=nope"));
    expect(stored(mine)).toBeDefined();
  });
});
