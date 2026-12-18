import "server-only";
import { db } from "./db";

/**
 * Growth numbers for the owners (page /stats, and /api/metrics for scripts/metrics.mjs).
 * Guest demo users and demo families are left out everywhere.
 *
 * - signup: a real (non-guest) account was created
 * - household: a real family was created; `source` is the ?ref= / utm_source its first employer came with
 * - activated household: has a caretaker who joined and at least one expense
 * - funnelByRef: per (week a household was created, source) counts, for the last 12 weeks (Monday, Taiwan time).
 *   caregiverJoined: an active caretaker member exists. activated (stricter than `sources[].activated`, which is
 *   caretaker + any expense): caretakers logged 3+ expenses within 7 days of the first caretaker ever added; households
 *   whose 7 days are not over yet read low, so the newest weeks are provisional. Weeks here are Taiwan Mondays, unlike
 *   the rolling `weeks` series. bothActive4w (roles pooled across members): among households at least 4 weeks old (matured), an employer and a
 *   caretaker each have an audit entry in every one of the 4 weeks after creation. Counts only, no ids or names.
 * - weekly active user: did something in the app (any add, edit, confirm…) in the 7 days,
 *   or, for the current week only, opened it (sessions refresh at most once a day)
 */
const DAY = 86400_000;
const WEEK = 7 * DAY;

type UserRow = { id: string; createdAt: string | number; isAnonymous: number | null; email: string };

function realUsers() {
  const rows = db.prepare(`select id, createdAt, isAnonymous, email from user`).all() as UserRow[];
  return rows
    .filter((u) => !u.isAnonymous && !u.email.endsWith("@demo.carecash.local"))
    .map((u) => ({ id: u.id, at: new Date(u.createdAt).getTime() }));
}

function actorsBetween(from: number, to: number) {
  return (
    db
      .prepare(
        `select distinct m.user_id as id from audit a
         join member m on m.id = a.member_id
         join family f on f.id = a.family_id
         where f.demo = 0 and a.at >= ? and a.at < ?`,
      )
      .all(from, to) as { id: string }[]
  ).map((r) => r.id);
}

function openedSince(from: number, real: Set<string>) {
  const rows = db.prepare(`select distinct userId as id, updatedAt from session`).all() as { id: string; updatedAt: string | number }[];
  return rows.filter((r) => real.has(r.id) && new Date(r.updatedAt).getTime() >= from).map((r) => r.id);
}

const TAIPEI = 8 * 3600_000; // Taiwan has no daylight saving

/** Monday 00:00 Taiwan time of the week containing `ms`, as epoch ms. */
function weekStartTaipei(ms: number) {
  const local = ms + TAIPEI;
  const dayIdx = Math.floor(local / DAY); // days since Thursday 1970-01-01
  const sinceMonday = (dayIdx + 3) % 7; // 1970-01-01 was a Thursday
  return (dayIdx - sinceMonday) * DAY - TAIPEI;
}

export type FunnelRow = {
  week: string;
  source: string;
  families: number;
  caregiverJoined: number;
  activated: number;
  matured: number;
  bothActive4w: number | null;
};

/** Signup to caregiver joined to activated to still-active, per first-touch source and creation week (last 12 weeks). */
function funnelByRef(now: number): FunnelRow[] {
  const firstWeek = weekStartTaipei(now) - 11 * WEEK;
  const fams = db
    .prepare(`select id, created_at, coalesce(source, '(direct)') as source from family where demo = 0 and created_at >= ?`)
    .all(firstWeek) as { id: string; created_at: number; source: string }[];
  const joined = new Map(
    (db
      .prepare(
        `select m.family_id as id, min(m.created_at) as at from member m join family f on f.id = m.family_id
         where f.demo = 0 and f.created_at >= ? and m.role = 'caretaker' group by m.family_id`,
      )
      .all(firstWeek) as { id: string; at: number }[]).map((r) => [r.id, r.at]),
  );
  const activeCaretaker = new Set(
    (db
      .prepare(
        `select distinct m.family_id as id from member m join family f on f.id = m.family_id
         where f.demo = 0 and f.created_at >= ? and m.role = 'caretaker' and m.active = 1`,
      )
      .all(firstWeek) as { id: string }[]).map((r) => r.id),
  );
  const logged = new Map<string, number[]>();
  for (const r of db
    .prepare(
      `select e.family_id as id, e.created_at as at from expense e
       join member m on m.id = e.member_id join family f on f.id = e.family_id
       where f.demo = 0 and f.created_at >= ? and m.role = 'caretaker'`,
    )
    .all(firstWeek) as { id: string; at: number }[]) {
    (logged.get(r.id) ?? logged.set(r.id, []).get(r.id)!).push(r.at);
  }
  const acts = new Map<string, { admin: number[]; caretaker: number[] }>();
  for (const r of db
    .prepare(
      `select a.family_id as id, m.role as role, a.at as at from audit a
       join member m on m.id = a.member_id join family f on f.id = a.family_id
       where f.demo = 0 and f.created_at >= ? and a.at >= f.created_at`,
    )
    .all(firstWeek) as { id: string; role: "admin" | "caretaker"; at: number }[]) {
    const a = acts.get(r.id) ?? acts.set(r.id, { admin: [], caretaker: [] }).get(r.id)!;
    a[r.role].push(r.at);
  }

  const rows = new Map<string, FunnelRow>();
  for (const f of fams) {
    const wk = weekStartTaipei(f.created_at);
    const week = new Date(wk + TAIPEI).toISOString().slice(0, 10);
    const key = `${week}\u0000${f.source}`;
    const row = rows.get(key) ?? rows.set(key, { week, source: f.source, families: 0, caregiverJoined: 0, activated: 0, matured: 0, bothActive4w: null }).get(key)!;
    row.families++;
    const j = joined.get(f.id);
    if (j !== undefined && activeCaretaker.has(f.id)) row.caregiverJoined++;
    if (j !== undefined) {
      if ((logged.get(f.id) ?? []).filter((t) => t >= j && t < j + WEEK).length >= 3) row.activated++;
    }
    if (now >= f.created_at + 4 * WEEK) {
      row.matured++;
      const a = acts.get(f.id);
      const everyWeek = (ts: number[]) => [0, 1, 2, 3].every((k) => ts.some((t) => t >= f.created_at + k * WEEK && t < f.created_at + (k + 1) * WEEK));
      if (a && everyWeek(a.admin) && everyWeek(a.caretaker)) row.bothActive4w = (row.bothActive4w ?? 0) + 1;
    }
  }
  for (const r of rows.values()) if (r.matured > 0 && r.bothActive4w === null) r.bothActive4w = 0;
  return [...rows.values()].sort((a, b) => (a.week === b.week ? a.source.localeCompare(b.source) : a.week < b.week ? 1 : -1));
}

export function metrics(now = Date.now()) {
  const users = realUsers();
  const real = new Set(users.map((u) => u.id));
  const families = db
    .prepare(
      `select f.id, f.created_at, coalesce(f.source, '(direct)') as source,
        exists(select 1 from member m where m.family_id = f.id and m.role = 'caretaker' and m.active = 1) as has_caretaker,
        exists(select 1 from expense e where e.family_id = f.id) as has_expense,
        exists(select 1 from expense e join member m on m.id = e.member_id where e.family_id = f.id and m.role = 'caretaker') as caretaker_logged,
        exists(select 1 from cash c where c.family_id = f.id) as has_cash,
        (select max(at) from audit a where a.family_id = f.id) as last_at
       from family f where f.demo = 0`,
    )
    .all() as { id: string; created_at: number; source: string; has_caretaker: number; has_expense: number; caretaker_logged: number; has_cash: number; last_at: number | null }[];

  const weekStart = now - WEEK;
  const activeNow = new Set([...actorsBetween(weekStart, now + 1), ...openedSince(weekStart, real)].filter((id) => real.has(id)));

  const weeks = Array.from({ length: 8 }, (_, i) => {
    const to = now - i * WEEK;
    const from = to - WEEK;
    return {
      weekEnding: new Date(to).toISOString().slice(0, 10),
      signups: users.filter((u) => u.at >= from && u.at < to).length,
      households: families.filter((f) => f.created_at >= from && f.created_at < to).length,
      activeUsers: i === 0 ? activeNow.size : actorsBetween(from, to).filter((id) => real.has(id)).length,
    };
  });

  const bySource = new Map<string, { households: number; activated: number; activeLast7d: number }>();
  for (const f of families) {
    const s = bySource.get(f.source) ?? { households: 0, activated: 0, activeLast7d: 0 };
    s.households++;
    if (f.has_caretaker && f.has_expense) s.activated++;
    if (f.last_at && f.last_at >= weekStart) s.activeLast7d++;
    bySource.set(f.source, s);
  }

  // Where families stall: each step counts households (except the first, which counts accounts)
  const funnel = [
    { step: "Signed up (accounts)", count: users.length },
    { step: "Created a family", count: families.length },
    { step: "Gave household cash", count: families.filter((f) => f.has_cash).length },
    { step: "Caregiver joined", count: families.filter((f) => f.has_caretaker).length },
    { step: "Caregiver logged an expense", count: families.filter((f) => f.caretaker_logged).length },
    { step: "Active in the last 7 days", count: families.filter((f) => f.last_at && f.last_at >= weekStart).length },
  ];

  return {
    at: new Date(now).toISOString(),
    funnel,
    goal: { signups: 1000, weeklyActiveUsers: 100 },
    totals: {
      signups: users.length,
      households: families.length,
      householdsWithCaretaker: families.filter((f) => f.has_caretaker).length,
      activatedHouseholds: families.filter((f) => f.has_caretaker && f.has_expense).length,
      weeklyActiveUsers: activeNow.size,
      weeklyActiveHouseholds: families.filter((f) => f.last_at && f.last_at >= weekStart).length,
    },
    weeks,
    funnelByRef: funnelByRef(now),
    speed: speed(now),
    sources: [...bySource.entries()].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.households - a.households),
  };
}

/** How fast the app feels on real phones in the last 7 days: per kind ("tap", "save") and screen, the median and slowest 10%. */
export function speed(now = Date.now()) {
  const rows = db.prepare("select kind, route, ms from rum where at >= ? order by kind, route, ms").all(now - WEEK) as { kind: string; route: string; ms: number }[];
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const k = `${r.kind} ${r.route}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r.ms);
  }
  const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
  return [...groups.entries()]
    .map(([k, ms]) => ({ kind: k.split(" ")[0], route: k.slice(k.indexOf(" ") + 1), count: ms.length, p50: pct(ms, 0.5), p90: pct(ms, 0.9) }))
    .sort((a, b) => b.count - a.count);
}

export type Metrics = ReturnType<typeof metrics>;
