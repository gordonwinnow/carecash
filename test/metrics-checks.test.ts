import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import { integrity, stalled } from "@/lib/metrics";
import { ackCash, addExpenseInstant, giveCashInstant } from "@/app/actions";
import { timeAt } from "./fake";
import { as, form, household, member } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());
afterEach(() => vi.unstubAllEnvs());

const HOUR = 3600_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
  for (const t of ["audit", "payslip", "record", "expense", "cash", "invite", "member", "family"]) db.exec(`delete from ${t}`);
});
afterEach(() => vi.useRealTimers());

/** A household made `hoursAgo` hours ago, with only its employer. */
function bare(hoursAgo: number, demo = false) {
  const familyId = newId();
  db.prepare("insert into family (id, name, created_at, demo) values (?, ?, ?, ?)").run(familyId, "F", Date.now() - hoursAgo * HOUR, demo ? 1 : 0);
  return { familyId, admin: member(familyId, "admin") };
}
function invite(familyId: string, createdBy: string, expiresInHours: number) {
  db.prepare("insert into invite (code, family_id, role, created_by, created_at, expires_at) values (?, ?, 'caretaker', ?, ?, ?)").run(
    newId(), familyId, createdBy, Date.now() - HOUR, Date.now() + expiresInHours * HOUR,
  );
}
function caregiverJoined(familyId: string, hoursAgo: number) {
  const p = member(familyId, "caretaker");
  db.prepare("update member set created_at = ? where id = ?").run(Date.now() - hoursAgo * HOUR, p.memberId);
  return p;
}

describe("stalled", () => {
  it("counts households with no caregiver after 48 hours, by the state of their invites", () => {
    bare(72); // never invited
    const open = bare(50);
    invite(open.familyId, open.admin.memberId, 24);
    const expired = bare(24 * 10);
    invite(expired.familyId, expired.admin.memberId, -24);
    bare(47); // too new to call stalled
    bare(100, true); // demo households never count
    expect(stalled().noCaregiver48h).toEqual({ total: 3, noInvite: 1, inviteOpen: 1, inviteExpired: 1 });
  });

  it("lists those households oldest first by age, invite state, owner, source and activity, with no ids or names", async () => {
    db.exec("create table if not exists user (id text primary key, email text)");
    const open = bare(50); // made first, but younger
    invite(open.familyId, open.admin.memberId, 24);
    const old = bare(24 * 9);
    db.prepare("update family set source = ? where id = ?").run("threads", old.familyId);
    db.prepare("insert or ignore into user (id, email) values (?, ?)").run(old.admin.userId, `${old.admin.userId}@test.local`);
    const lapsed = bare(24 * 5);
    invite(lapsed.familyId, lapsed.admin.memberId, -24);
    as(lapsed.admin, lapsed.familyId);
    await addExpenseInstant(form({ amount: "80", category: "food" }));
    bare(47);
    bare(100, true);
    expect(stalled().noCaregiver48hHouseholds.map((h) => h.owner)).toEqual([null, null, null]); // no owner list: can't tell
    vi.stubEnv("OWNER_EMAILS", `${old.admin.userId}@test.local`);
    const list = stalled().noCaregiver48hHouseholds;
    expect(list).toEqual([
      { age: "7-13d", invite: "none", owner: true, source: "(few)", recorded: false },
      { age: "2-6d", invite: "expired", owner: false, source: null, recorded: true },
      { age: "2-6d", invite: "open", owner: false, source: null, recorded: false },
    ]);
    for (const id of [old.familyId, open.familyId, lapsed.familyId, old.admin.userId]) expect(JSON.stringify(list)).not.toContain(id);
    expect(JSON.stringify(list)).not.toContain("test.local");
  });

  it("shows a source in the list only when 3 or more households share it", () => {
    for (const h of [bare(72), bare(80), bare(90)]) db.prepare("update family set source = 'threads' where id = ?").run(h.familyId);
    const one = bare(100);
    db.prepare("update family set source = 'flyer' where id = ?").run(one.familyId);
    const shown = stalled().noCaregiver48hHouseholds.map((h) => h.source);
    expect(shown.filter((s) => s === "threads")).toHaveLength(3);
    expect(shown).toContain("(few)");
    expect(shown).not.toContain("flyer");
  });

  it("lists at most 20 households", () => {
    for (let i = 0; i < 22; i++) bare(72 + i);
    const list = stalled().noCaregiver48hHouseholds;
    expect(list).toHaveLength(20);
    expect(list[0].age).toBe("2-6d");
  });

  it("counts a caregiver who joined 72+ hours ago and has logged nothing", async () => {
    const quiet = bare(24 * 5);
    caregiverJoined(quiet.familyId, 80);
    const busy = bare(24 * 5);
    const c = caregiverJoined(busy.familyId, 80);
    as(c, busy.familyId);
    await addExpenseInstant(form({ amount: "120", category: "food" }));
    const recent = bare(24 * 5);
    caregiverJoined(recent.familyId, 70);
    expect(stalled().caregiverNoExpense72h).toBe(1);
    expect(stalled().noCaregiver48h.total).toBe(0);
  });

  it("counts households with household cash left unconfirmed for 48 hours", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await giveCashInstant(form({ who: h.caretaker.memberId, amount: "3000" }));
    expect(stalled().cashUnconfirmed48h).toBe(0);
    timeAt("2026-12-12T13:00:00+08:00");
    expect(stalled().cashUnconfirmed48h).toBe(1);
    const cashId = (db.prepare("select id from cash").get() as { id: string }).id;
    as(h.caretaker, h.familyId);
    await ackCash(cashId);
    expect(stalled().cashUnconfirmed48h).toBe(0);
  });
});

describe("integrity", () => {
  const clean = { otherHousehold: 0, notPositive: 0, confirmedByOther: 0, historyOutsideHousehold: 0 };

  it("is all zeros after the normal flow: cash given and confirmed, expenses logged", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await giveCashInstant(form({ who: h.caretaker.memberId, amount: "3000" }));
    as(h.caretaker, h.familyId);
    await ackCash((db.prepare("select id from cash").get() as { id: string }).id);
    await addExpenseInstant(form({ amount: "250", category: "food" }));
    expect(integrity()).toEqual(clean);
  });

  it("counts a row that names a member of another household", () => {
    const a = household("A");
    const b = household("B");
    db.prepare("insert into expense (id, family_id, member_id, amount, spent_at, created_at) values (?, ?, ?, 100, ?, ?)").run(
      newId(), a.familyId, b.caretaker.memberId, Date.now(), Date.now(),
    );
    db.prepare("insert into cash (id, family_id, caretaker_id, amount, given_by, created_at) values (?, ?, ?, 100, ?, ?)").run(
      newId(), a.familyId, a.caretaker.memberId, b.admin.memberId, Date.now(),
    );
    expect(integrity()).toEqual({ ...clean, otherHousehold: 2 });
  });

  it("counts amounts of zero or less", () => {
    const h = household();
    db.prepare("insert into expense (id, family_id, member_id, amount, spent_at, created_at) values (?, ?, ?, 0, ?, ?)").run(
      newId(), h.familyId, h.caretaker.memberId, Date.now(), Date.now(),
    );
    db.prepare("insert into cash (id, family_id, caretaker_id, amount, given_by, created_at) values (?, ?, ?, -5, ?, ?)").run(
      newId(), h.familyId, h.caretaker.memberId, h.admin.memberId, Date.now(),
    );
    expect(integrity()).toEqual({ ...clean, notPositive: 2 });
  });

  it("counts money marked received by someone other than its caregiver, and history written from outside", () => {
    const h = household();
    const outsider = household("Other").admin;
    const cashId = newId();
    db.prepare("insert into cash (id, family_id, caretaker_id, amount, given_by, created_at, ack_at) values (?, ?, ?, 100, ?, ?, ?)").run(
      cashId, h.familyId, h.caretaker.memberId, h.admin.memberId, Date.now(), Date.now(),
    );
    db.prepare("insert into audit (id, family_id, member_id, entity, entity_id, action, at) values (?, ?, ?, 'cash', ?, 'ack', ?)").run(
      newId(), h.familyId, outsider.memberId, cashId, Date.now(),
    );
    expect(integrity()).toEqual({ ...clean, confirmedByOther: 1, historyOutsideHousehold: 1 });
  });
});
