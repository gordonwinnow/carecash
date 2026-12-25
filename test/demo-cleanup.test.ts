import { describe, expect, it } from "vitest";
import { db, newId } from "@/lib/db";
import { cleanupDemo, DEMO_MAX_AGE, startDemoCleanup } from "@/lib/demo";
import { count, household } from "./seed";

const DAY = 24 * 3600 * 1000;
const PER_FAMILY = ["audit", "cash", "expense", "record", "invite", "checklist_done", "payslip", "member"];

/** A household of the given age with one row in every per-household table. */
function filled(demo: boolean, ageDays: number) {
  const h = household(demo ? "Demo" : "Real");
  const at = Date.now() - ageDays * DAY;
  db.prepare("update family set demo = ?, created_at = ? where id = ?").run(demo ? 1 : 0, at, h.familyId);
  const f = h.familyId, a = h.admin.memberId, c = h.caretaker.memberId;
  db.prepare("insert into cash (id, family_id, caretaker_id, amount, given_by, created_by, created_at) values (?, ?, ?, 1000, ?, ?, ?)").run(newId(), f, c, a, a, at);
  db.prepare("insert into expense (id, family_id, member_id, amount, category, spent_at, created_at) values (?, ?, ?, 100, 'food', ?, ?)").run(newId(), f, c, at, at);
  db.prepare("insert into record (id, family_id, caretaker_id, kind, amount, date, created_by, created_at) values (?, ?, ?, 'salary', 20000, '2026-12-01', ?, ?)").run(newId(), f, c, a, at);
  db.prepare("insert into invite (code, family_id, role, created_by, created_at, expires_at) values (?, ?, 'caretaker', ?, ?, ?)").run(newId().slice(0, 12), f, a, at, at + 7 * DAY);
  db.prepare("insert into audit (id, family_id, member_id, entity, entity_id, action, at) values (?, ?, ?, 'cash', ?, 'create', ?)").run(newId(), f, a, newId(), at);
  db.prepare("insert into checklist_done (family_id, member_id, item_key, period, done_at, done_by) values (?, ?, 'pay', '2026-12', ?, ?)").run(f, c, at, a);
  db.prepare("insert into payslip (id, family_id, member_id, month, lang, data, created_by, created_at, updated_at) values (?, ?, ?, '2026-12', 'id', '{}', ?, ?, ?)").run(newId(), f, c, a, at, at);
  return f;
}

const rows = (f: string) => PER_FAMILY.reduce((n, t) => n + count(t, "family_id = ?", f), 0) + count("family", "id = ?", f);

describe("demo clean-up", () => {
  it("deletes demo households older than 3 days, with every row in them, and never a real household", () => {
    const realOld = filled(false, 400);
    const realNew = filled(false, 0);
    const demoOld = filled(true, 4);
    const demoNew = filled(true, 1);
    const before = { realOld: rows(realOld), realNew: rows(realNew), demoNew: rows(demoNew) };
    expect(before.realOld).toBe(PER_FAMILY.length + 1 + 1); // two members, one row in each other table, the family

    expect(cleanupDemo()).toBe(1);

    expect(rows(demoOld)).toBe(0);
    expect(rows(realOld)).toBe(before.realOld);
    expect(rows(realNew)).toBe(before.realNew);
    expect(rows(demoNew)).toBe(before.demoNew);
  });

  it("keeps a demo household until it is a full 3 days old", () => {
    const f = filled(true, 0);
    const created = (db.prepare("select created_at from family where id = ?").get(f) as { created_at: number }).created_at;
    cleanupDemo(created + DEMO_MAX_AGE);
    expect(count("family", "id = ?", f)).toBe(1);
    cleanupDemo(created + DEMO_MAX_AGE + 1);
    expect(rows(f)).toBe(0);
  });

  it("a real household stays even when the clock says it is years old", () => {
    const f = filled(false, 0);
    const before = rows(f);
    cleanupDemo(Date.now() + 5 * 365 * DAY);
    expect(rows(f)).toBe(before);
  });

  it("the server timer runs the clean-up at start, without waiting for anyone to open the demo", () => {
    const f = filled(true, 5);
    startDemoCleanup(60_000);
    expect(count("family", "id = ?", f)).toBe(0);
  });
});
