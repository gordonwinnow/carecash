import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import { habits } from "@/lib/metrics";
import { timeAt } from "./fake";
import { member } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

const DAY = 86400_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
  for (const t of ["audit", "payslip", "record", "expense", "cash", "invite", "member", "family"]) db.exec(`delete from ${t}`);
});
afterEach(() => vi.useRealTimers());

function fam(daysAgo = 1, opts: { demo?: boolean; source?: string | null } = {}) {
  const familyId = newId();
  db.prepare("insert into family (id, name, created_at, demo, source) values (?, ?, ?, ?, ?)").run(
    familyId, "Secret Name", Date.now() - daysAgo * DAY, opts.demo ? 1 : 0, opts.source ?? null,
  );
  return { familyId, admin: member(familyId, "admin"), caretaker: member(familyId, "caretaker") };
}
function salary(f: ReturnType<typeof fam>, acked: boolean, kind = "salary") {
  db.prepare("insert into record (id, family_id, caretaker_id, kind, amount, date, created_by, created_at, ack_at) values (?, ?, ?, ?, 20000, '2026-12-01', ?, ?, ?)").run(
    newId(), f.familyId, f.caretaker.memberId, kind, f.admin.memberId, Date.now(), acked ? Date.now() : null,
  );
}
function expense(familyId: string, payer: string, by: string | null, daysAgo: number) {
  const at = Date.now() - daysAgo * DAY;
  db.prepare("insert into expense (id, family_id, member_id, amount, category, spent_at, created_at, created_by) values (?, ?, ?, 100, 'food', ?, ?, ?)").run(
    newId(), familyId, payer, at, at, by,
  );
}

describe("habits", () => {
  it("salaryConfirmed counts real households with a confirmed salary", () => {
    const a = fam();
    salary(a, true);
    salary(a, true); // same household counts once
    salary(fam(), false); // not confirmed
    salary(fam(), true, "health"); // not salary
    salary(fam(1, { demo: true }), true); // demo
    expect(habits().salaryConfirmed).toBe(1);
  });

  it("employerLogsShopping counts employers who typed an expense in the last 28 days", () => {
    const a = fam();
    expense(a.familyId, a.caretaker.memberId, a.admin.memberId, 3); // employer typed a caregiver's expense
    const b = fam();
    expense(b.familyId, b.admin.memberId, null, 10); // old row, payer is the employer
    const c = fam();
    expense(c.familyId, c.caretaker.memberId, c.caretaker.memberId, 1); // caregiver only
    const d = fam(60);
    expense(d.familyId, d.admin.memberId, d.admin.memberId, 29); // outside the window
    const e = fam(1, { demo: true });
    expense(e.familyId, e.admin.memberId, e.admin.memberId, 1); // demo
    expect(habits().employerLogsShopping).toBe(2);
  });

  it("bySource counts households made in the last 28 days and the activated ones, per source", () => {
    const act = fam(10, { source: "leona" });
    db.prepare("update member set created_at = ? where id = ?").run(Date.now() - 10 * DAY, act.caretaker.memberId);
    for (const k of [0, 1, 2]) expense(act.familyId, act.caretaker.memberId, act.caretaker.memberId, 9 - k);
    fam(2, { source: "leona" });
    fam(3);
    fam(30, { source: "leona" }); // too old
    fam(1, { source: "leona", demo: true }); // demo
    fam(1, { source: "x".repeat(100) });
    const rows = habits().bySource;
    expect(rows[0]).toEqual({ source: "leona", households: 2, activated: 1 });
    expect(rows).toContainEqual({ source: null, households: 1, activated: 0 });
    expect(rows).toContainEqual({ source: "(other)", households: 1, activated: 0 }); // not a well-formed code
    expect(rows).toHaveLength(3);
  });

  it("caps bySource at 20 rows, most households first", () => {
    for (let i = 0; i < 25; i++) fam(1, { source: `s${i}` });
    fam(1, { source: "s3" });
    const rows = habits().bySource;
    expect(rows).toHaveLength(20);
    expect(rows[0]).toEqual({ source: "s3", households: 2, activated: 0 });
  });

  it("returns counts only, no names or ids", () => {
    const a = fam(1, { source: "leona" });
    salary(a, true);
    expense(a.familyId, a.admin.memberId, a.admin.memberId, 1);
    const json = JSON.stringify(habits());
    for (const v of [a.familyId, a.admin.memberId, a.admin.userId, a.caretaker.memberId, "Secret Name", "admin", "caretaker"]) expect(json).not.toContain(v);
    const out = habits();
    expect(Object.keys(out).sort()).toEqual(["bySource", "employerLogsShopping", "salaryConfirmed"]);
    for (const r of out.bySource) expect(Object.keys(r).sort()).toEqual(["activated", "households", "source"]);
  });
});
