import { describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import { removeDevice, saveNotify } from "@/app/actions";
import { fake, settle } from "./fake";
import { as, count, household, member } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

type Prefs = { notify_low: number; low_threshold: number; notify_expense: number; notify_cash: number };
const prefs = (memberId: string) =>
  db.prepare("select notify_low, low_threshold, notify_expense, notify_cash from member where id = ?").get(memberId) as Prefs;
const DEFAULT = { notify_low: 1, low_threshold: 1000, notify_expense: 0, notify_cash: 0 };
const ALL_ON = { notify_low: true, low_threshold: 500, notify_expense: true, notify_cash: true };

const device = (userId: string, endpoint = `https://fcm.googleapis.com/fcm/send/${newId()}`) => {
  db.prepare("insert into push_sub (id, user_id, kind, endpoint, keys, lang, created_at) values (?, ?, 'web', ?, '{}', 'en', ?)").run(
    newId(), userId, endpoint, Date.now(),
  );
  return endpoint;
};
const devices = (userId: string) => count("push_sub", "user_id = ?", userId);

describe("saveNotify", () => {
  it("saves my choices on my own member row", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await saveNotify(ALL_ON);
    expect(prefs(h.caretaker.memberId)).toEqual({ notify_low: 1, low_threshold: 500, notify_expense: 1, notify_cash: 1 });
  });

  it("does not change anyone else in the household", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await saveNotify(ALL_ON);
    expect(prefs(h.admin.memberId)).toEqual(DEFAULT);
  });

  it("does not change another household, even one named in the cookie", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, b.familyId);
    await saveNotify(ALL_ON);
    expect(prefs(a.admin.memberId).notify_cash).toBe(1);
    expect(prefs(b.admin.memberId)).toEqual(DEFAULT);
    expect(prefs(b.caretaker.memberId)).toEqual(DEFAULT);
  });

  it("is kept per household for someone in two", async () => {
    const a = household("A");
    const b = household("B");
    const meInB = member(b.familyId, "caretaker");
    db.prepare("update member set user_id = ? where id = ?").run(a.caretaker.userId, meInB.memberId);
    as(a.caretaker, b.familyId);
    await saveNotify(ALL_ON);
    expect(prefs(meInB.memberId).notify_expense).toBe(1);
    expect(prefs(a.caretaker.memberId)).toEqual(DEFAULT);
  });

  it("can turn everything off", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await saveNotify({ notify_low: false, low_threshold: 0, notify_expense: false, notify_cash: false });
    expect(prefs(h.admin.memberId)).toEqual({ notify_low: 0, low_threshold: 0, notify_expense: 0, notify_cash: 0 });
  });

  it.each([
    [-50, 0],
    [1234.6, 1235],
    [99_999_999, 10_000_000],
    [Number.NaN, 0],
    ["abc" as unknown as number, 0],
  ])("keeps the low-balance number in range (%s gives %s)", async (given, saved) => {
    const h = household();
    as(h.admin, h.familyId);
    await saveNotify({ ...ALL_ON, low_threshold: given });
    expect(prefs(h.admin.memberId).low_threshold).toBe(saved);
  });

  it("needs a signed-in member", async () => {
    const h = household();
    fake.user = null;
    fake.cookies.clear();
    expect(await settle(saveNotify(ALL_ON))).toBe("/sign-in");
    as({ userId: newId(), memberId: "" }, h.familyId);
    expect(await settle(saveNotify(ALL_ON))).toBe("/start");
    expect(prefs(h.admin.memberId)).toEqual(DEFAULT);
    expect(prefs(h.caretaker.memberId)).toEqual(DEFAULT);
  });
});

describe("removeDevice", () => {
  it("removes my own device", async () => {
    const h = household();
    const mine = device(h.caretaker.userId);
    const other = device(h.caretaker.userId);
    as(h.caretaker, h.familyId);
    await removeDevice(mine);
    expect(count("push_sub", "endpoint = ?", mine)).toBe(0);
    expect(count("push_sub", "endpoint = ?", other)).toBe(1);
  });

  it("leaves someone else's device alone, in my household or another", async () => {
    const a = household("A");
    const b = household("B");
    const theirs = device(a.admin.userId);
    const elsewhere = device(b.caretaker.userId);
    as(a.caretaker, a.familyId);
    await removeDevice(theirs);
    await removeDevice(elsewhere);
    expect(devices(a.admin.userId)).toBe(1);
    expect(devices(b.caretaker.userId)).toBe(1);
  });

  it("does nothing when signed out", async () => {
    const h = household();
    const mine = device(h.admin.userId);
    fake.user = null;
    await removeDevice(mine);
    expect(devices(h.admin.userId)).toBe(1);
  });

  it("an unknown endpoint removes nothing", async () => {
    const h = household();
    device(h.admin.userId);
    as(h.admin, h.familyId);
    await removeDevice("https://fcm.googleapis.com/fcm/send/unknown");
    await removeDevice("");
    expect(devices(h.admin.userId)).toBe(1);
  });
});
