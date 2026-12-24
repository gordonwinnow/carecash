import { describe, expect, it } from "vitest";
import { db, newId } from "@/lib/db";
import { metrics } from "@/lib/metrics";

const NOW = Date.parse("2026-12-17T12:00:00+08:00"); // a Thursday; its week starts Monday 2026-12-14
const at = (iso: string) => Date.parse(iso);
const DAY = 86400_000;

// metrics() also reads Better Auth's tables, which these tests do not set up
db.exec(`create table if not exists user (id text primary key, createdAt text, isAnonymous integer, email text);
  create table if not exists session (id text primary key, userId text, updatedAt text);`);

type Spec = {
  source?: string | null;
  created: string;
  demo?: boolean;
  caretakerJoined?: string;
  expenses?: string[]; // when the caretaker logged them
  adminActiveWeeks?: number[]; // weeks after creation (0..3) with an employer action
  caretakerActiveWeeks?: number[];
};

function make(s: Spec) {
  const fid = newId();
  const created = at(s.created);
  db.prepare("insert into family (id, name, created_at, source, demo) values (?, ?, ?, ?, ?)").run(fid, "Secret Family Name", created, s.source ?? null, s.demo ? 1 : 0);
  const mem = (role: "admin" | "caretaker", when: number) => {
    const id = newId();
    db.prepare("insert into member (id, family_id, user_id, role, name, created_at) values (?, ?, ?, ?, ?, ?)").run(id, fid, newId(), role, "Secret Name", when);
    return id;
  };
  const admin = mem("admin", created);
  const caretaker = s.caretakerJoined ? mem("caretaker", at(s.caretakerJoined)) : null;
  for (const t of s.expenses ?? []) {
    db.prepare("insert into expense (id, family_id, member_id, amount, spent_at, created_at) values (?, ?, ?, 100, ?, ?)").run(newId(), fid, caretaker!, at(t), at(t));
  }
  const audit = (memberId: string, week: number) =>
    db.prepare("insert into audit (id, family_id, member_id, entity, entity_id, action, at) values (?, ?, ?, 'expense', ?, 'add', ?)")
      .run(newId(), fid, memberId, newId(), created + week * 7 * DAY + DAY);
  for (const w of s.adminActiveWeeks ?? []) audit(admin, w);
  for (const w of s.caretakerActiveWeeks ?? []) audit(caretaker!, w);
  return fid;
}

const rows = () => metrics(NOW).funnelByRef;
const row = (week: string, source: string) => rows().find((r) => r.week === week && r.source === source);

describe("funnelByRef", () => {
  it("counts each column per (week, source)", () => {
    // fully engaged: caregiver joined, 3 expenses in 7 days, both sides active in all 4 weeks
    make({ source: "broker1", created: "2026-11-02T10:00:00+08:00", caretakerJoined: "2026-11-03T10:00:00+08:00",
      expenses: ["2026-11-03T12:00:00+08:00", "2026-11-05T12:00:00+08:00", "2026-11-09T09:00:00+08:00"],
      adminActiveWeeks: [0, 1, 2, 3], caretakerActiveWeeks: [0, 1, 2, 3] });
    // joined but only 2 expenses in the first 7 days (the third comes on day 9), employer only
    make({ source: "broker1", created: "2026-11-05T10:00:00+08:00", caretakerJoined: "2026-11-06T10:00:00+08:00",
      expenses: ["2026-11-06T12:00:00+08:00", "2026-11-07T12:00:00+08:00", "2026-11-15T12:00:00+08:00"],
      adminActiveWeeks: [0, 1, 2, 3], caretakerActiveWeeks: [0, 1, 2] });
    // never got a caregiver
    make({ source: "flyer", created: "2026-11-03T10:00:00+08:00", adminActiveWeeks: [0] });
    // too young to judge the 4 weeks, but already activated
    make({ source: null, created: "2026-12-15T10:00:00+08:00", caretakerJoined: "2026-12-15T11:00:00+08:00",
      expenses: ["2026-12-15T12:00:00+08:00", "2026-12-16T12:00:00+08:00", "2026-12-17T08:00:00+08:00"] });

    expect(row("2026-11-02", "broker1")).toEqual({ week: "2026-11-02", source: "broker1", families: 2, caregiverJoined: 2, activated: 1, matured: 2, bothActive4w: 1 });
    expect(row("2026-11-02", "flyer")).toEqual({ week: "2026-11-02", source: "flyer", families: 1, caregiverJoined: 0, activated: 0, matured: 1, bothActive4w: 0 });
    expect(row("2026-12-14", "(direct)")).toEqual({ week: "2026-12-14", source: "(direct)", families: 1, caregiverJoined: 1, activated: 1, matured: 0, bothActive4w: null });
  });

  it("still counts a caregiver who joined and left since, so activated is never above joined", () => {
    const fid = make({ source: "left", created: "2026-12-01T10:00:00+08:00", caretakerJoined: "2026-12-01T11:00:00+08:00",
      expenses: ["2026-12-02T12:00:00+08:00", "2026-12-03T12:00:00+08:00", "2026-12-04T12:00:00+08:00"] });
    db.prepare("update member set active = 0 where family_id = ? and role = 'caretaker'").run(fid);
    expect(row("2026-11-30", "left")).toMatchObject({ families: 1, caregiverJoined: 1, activated: 1 });
    for (const r of rows()) expect(r.activated).toBeLessThanOrEqual(r.caregiverJoined);
  });

  it("uses one activated rule: the headline, the sources and the funnel agree", () => {
    // one expense only: counted as activated before, not now
    make({ source: "loose", created: "2026-12-01T10:00:00+08:00", caretakerJoined: "2026-12-01T11:00:00+08:00", expenses: ["2026-12-02T12:00:00+08:00"] });
    const m = metrics(NOW);
    expect(m.sources.find((s) => s.source === "loose")).toMatchObject({ households: 1, activated: 0 });
    const sum = (k: "activated" | "caregiverJoined") => m.funnelByRef.reduce((a, r) => a + r[k], 0);
    // every household in this file was created inside the funnel's 12 weeks
    expect(m.totals.activatedHouseholds).toBe(sum("activated"));
    expect(m.sources.reduce((a, s) => a + s.activated, 0)).toBe(sum("activated"));
    expect(m.totals.householdsWithCaretaker).toBe(sum("caregiverJoined"));
    expect(m.totals.activatedHouseholds).toBeLessThanOrEqual(m.totals.householdsWithCaretaker);
  });

  it("leaves out demo families", () => {
    make({ source: "demo-ref", created: "2026-12-01T10:00:00+08:00", demo: true, caretakerJoined: "2026-12-01T11:00:00+08:00" });
    expect(rows().some((r) => r.source === "demo-ref")).toBe(false);
  });

  it("covers the last 12 weeks, with weeks starting Monday in Taiwan time", () => {
    make({ source: "edge", created: "2026-09-28T00:00:00+08:00" }); // first Monday inside the window
    make({ source: "edge", created: "2026-09-27T23:59:00+08:00" }); // Sunday night before it: outside
    make({ source: "edge", created: "2026-11-08T23:30:00+08:00" }); // Sunday night in Taiwan
    make({ source: "edge", created: "2026-11-09T00:30:00+08:00" }); // Monday morning in Taiwan (still Sunday in UTC)
    const edge = rows().filter((r) => r.source === "edge").map((r) => [r.week, r.families]).sort();
    expect(edge).toEqual([["2026-09-28", 1], ["2026-11-02", 1], ["2026-11-09", 1]]);
  });

  it("holds counts only: no ids, names or free text, and the old fields stay", () => {
    const m = metrics(NOW);
    for (const r of m.funnelByRef) {
      expect(Object.keys(r).sort()).toEqual(["activated", "bothActive4w", "caregiverJoined", "families", "matured", "source", "week"]);
      expect(r.source).toMatch(/^[a-z0-9_:.()-]{1,60}$/);
    }
    const json = JSON.stringify(m.funnelByRef);
    expect(json).not.toMatch(/Secret|@/);
    const ids = (db.prepare("select id from family union select id from member union select user_id from member").all() as { id?: string }[]).map((r) => Object.values(r)[0] as string);
    expect(ids.some((id) => json.includes(id))).toBe(false);
    expect(Object.keys(m)).toEqual(expect.arrayContaining(["at", "funnel", "goal", "totals", "weeks", "speed", "sources"]));
    expect(m.funnel[0].step).toBe("Signed up (accounts)");
  });
});
