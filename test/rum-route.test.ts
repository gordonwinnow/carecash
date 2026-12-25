import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { POST } from "@/app/api/rum/route";
import { _hits, allow, MAX, MAX_KEYS, WINDOW } from "@/app/api/rum/limit";

const SITE = "carecash.me";
const rows = () => (db.prepare("select count(*) n from rum").get() as { n: number }).n;
const tap = (route = "/expense/:id", ms = 120) => ({ kind: "tap", route, ms });

/** A POST to /api/rum as speed.tsx sends it (JSON array), from this site and one address */
const send = (body: unknown, ip = "203.0.113.7") =>
  POST(new Request(`https://${SITE}/api/rum`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { origin: `https://${SITE}`, host: SITE, "content-type": "application/json", "fly-client-ip": ip },
  }));

beforeEach(() => {
  db.prepare("delete from rum").run();
  _hits.clear();
});

describe("/api/rum: what one request and one address can store", () => {
  it("a normal batch from the page stores its rows", async () => {
    const res = await send([tap(), { kind: "save", route: "/", ms: 300.4 }, tap("/join/:code", 50)]);
    expect(res.status).toBe(204);
    expect(rows()).toBe(3);
    expect(db.prepare("select ms from rum where kind = 'save'").get()).toEqual({ ms: 300 });
  });

  it("keeps at most 20 rows of one request (the page's batch size)", async () => {
    await send(Array.from({ length: 50 }, () => tap()));
    expect(rows()).toBe(20);
  });

  it("drops bad samples", async () => {
    await send([
      tap("expense"), tap("/Expense"), tap("/" + "a".repeat(80)), tap("/a?b=1"),
      tap("/", -1), tap("/", 60_000), { kind: "tap", route: "/", ms: "5" }, { kind: "click", route: "/", ms: 5 },
      null, 7, { route: "/", ms: 5 },
      tap("/ok"),
    ]);
    expect(rows()).toBe(1);
  });

  it("the 61st request from one address in the window stores nothing, another address still can", async () => {
    for (let i = 0; i < MAX; i++) await send([tap()]);
    expect(rows()).toBe(MAX);
    const res = await send([tap()]);
    expect(res.status).toBe(204);
    expect(rows()).toBe(MAX);
    await send([tap()], "198.51.100.1");
    expect(rows()).toBe(MAX + 1);
  });

  it("an address is allowed again after the window", () => {
    for (let i = 0; i < MAX; i++) expect(allow("a", 0)).toBe(true);
    expect(allow("a", 1)).toBe(false);
    expect(allow("a", WINDOW)).toBe(true);
  });

  it("prunes old entries so the map cannot grow without bound", () => {
    for (let i = 0; i < MAX_KEYS; i++) allow(`old-${i}`, 0);
    expect(_hits.size).toBe(MAX_KEYS);
    allow("new", WINDOW + 1);
    expect(_hits.size).toBe(1);
    // All live: the oldest are dropped, the size stays at the cap
    for (let i = 0; i < MAX_KEYS + 5; i++) allow(`live-${i}`, WINDOW + 2);
    expect(_hits.size).toBeLessThanOrEqual(MAX_KEYS);
  });
});
