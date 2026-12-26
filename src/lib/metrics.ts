import "server-only";
import { db } from "./db";
import { shownRef } from "./ref";

/**
 * Growth numbers for the owners (page /stats, and /api/metrics for scripts/metrics.mjs).
 * Guest demo users and demo families are left out everywhere.
 *
 * - signup: a real (non-guest) account was created
 * - household: a real family was created; `source` is the ?ref= / utm_source its first employer came with
 * - joined: a caretaker has joined at some point, even if she has left since
 * - activated household: its caretakers logged 3+ expenses within 7 days of the first one joining. One rule for the
 *   headline, the sources and the funnel, so activated is never above joined
 * - funnelByRef: per (week a household was created, source) counts, for the last 12 weeks (Monday, Taiwan time; the
 *   rolling `weeks` series differs). Households whose 7 days are not over yet read low, so the newest weeks are
 *   provisional. bothActive4w (roles pooled across members): among households at least 4 weeks old (matured), an
 *   employer and a caretaker each have an audit entry in every one of the 4 weeks after creation. Counts only, no ids
 *   or names.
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

/** Every real household a caretaker has ever joined, and whether it was activated (see the top of this file). */
function joinedHouseholds() {
  const rows = db
    .prepare(
      `with first as (
         select m.family_id as id, min(m.created_at) as at from member m join family f on f.id = m.family_id
         where f.demo = 0 and m.role = 'caretaker' group by m.family_id)
       select first.id, (select count(*) from expense e join member m on m.id = e.member_id
         where e.family_id = first.id and m.role = 'caretaker' and e.created_at >= first.at and e.created_at < first.at + ?) as logged
       from first`,
    )
    .all(WEEK) as { id: string; logged: number }[];
  return new Map(rows.map((r) => [r.id, r.logged >= 3]));
}

/** Signup to caregiver joined to activated to still-active, per first-touch source and creation week (last 12 weeks). */
function funnelByRef(now: number, joined: Map<string, boolean>): FunnelRow[] {
  const firstWeek = weekStartTaipei(now) - 11 * WEEK;
  const fams = db
    .prepare(`select id, created_at, coalesce(source, '(direct)') as source from family where demo = 0 and created_at >= ?`)
    .all(firstWeek)
    .map((f) => ({ ...(f as { id: string; created_at: number; source: string }), source: shownRef((f as { source: string }).source) }));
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
    if (joined.has(f.id)) row.caregiverJoined++;
    if (joined.get(f.id)) row.activated++;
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
        exists(select 1 from expense e join member m on m.id = e.member_id where e.family_id = f.id and m.role = 'caretaker') as caretaker_logged,
        exists(select 1 from cash c where c.family_id = f.id) as has_cash,
        (select max(at) from audit a where a.family_id = f.id) as last_at
       from family f where f.demo = 0`,
    )
    .all()
    .map((f) => {
      const r = f as { id: string; created_at: number; source: string; caretaker_logged: number; has_cash: number; last_at: number | null };
      return { ...r, source: shownRef(r.source) };
    });

  const joined = joinedHouseholds();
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
    if (joined.get(f.id)) s.activated++;
    if (f.last_at && f.last_at >= weekStart) s.activeLast7d++;
    bySource.set(f.source, s);
  }

  // Where families stall: each step counts households (except the first, which counts accounts)
  const funnel = [
    { step: "Signed up (accounts)", count: users.length },
    { step: "Created a family", count: families.length },
    { step: "Gave household cash", count: families.filter((f) => f.has_cash).length },
    { step: "Caregiver joined", count: joined.size },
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
      householdsWithCaretaker: joined.size,
      activatedHouseholds: [...joined.values()].filter(Boolean).length,
      weeklyActiveUsers: activeNow.size,
      weeklyActiveHouseholds: families.filter((f) => f.last_at && f.last_at >= weekStart).length,
    },
    weeks,
    funnelByRef: funnelByRef(now, joined),
    speed: speed(now),
    stalled: stalled(now),
    integrity: integrity(),
    ...habits(now, joined),
    sources: [...bySource.entries()].map(([source, v]) => ({ source, ...v })).sort((a, b) => b.households - a.households),
  };
}

/**
 * Habits and sources, counts only, real households only (last 28 days = 4 weeks before `now`):
 * - salaryConfirmed: households with at least one salary record its caregiver has confirmed (ack_at set), ever
 * - employerLogsShopping: households where an employer typed in at least one expense in the last 28 days
 *   (who typed it is created_by; older rows without it count their payer)
 * - bySource: households created in the last 28 days per landing source (null for none, cut to 60 characters),
 *   and how many of them are activated under the rule at the top of this file; top 20 by households
 */
export function habits(now = Date.now(), joined = joinedHouseholds()) {
  const since = now - 4 * WEEK;
  const n = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { n: number }).n;
  const salaryConfirmed = n(
    `select count(*) as n from family f where f.demo = 0
       and exists(select 1 from record r where r.family_id = f.id and r.kind = 'salary' and r.ack_at is not null)`,
  );
  const employerLogsShopping = n(
    `select count(*) as n from family f where f.demo = 0 and exists(
       select 1 from expense e join member m on m.id = coalesce(e.created_by, e.member_id)
       where e.family_id = f.id and m.role = 'admin' and e.created_at >= ?)`,
    since,
  );
  const fams = db.prepare(`select id, source from family where demo = 0 and created_at >= ?`).all(since) as {
    id: string;
    source: string | null;
  }[];
  const by = new Map<string | null, { source: string | null; households: number; activated: number }>();
  for (const f of fams) {
    const source = f.source ? shownRef(f.source) : null;
    const row = by.get(source) ?? by.set(source, { source, households: 0, activated: 0 }).get(source)!;
    row.households++;
    if (joined.get(f.id)) row.activated++;
  }
  const bySource = [...by.values()].sort((a, b) => b.households - a.households).slice(0, 20);
  return { salaryConfirmed, employerLogsShopping, bySource };
}

/**
 * Households stuck at a step, for the daily round (counts only, real households only):
 * - noCaregiver48h: made 48+ hours ago and no caregiver has ever joined, split by the state of its invites
 *   (none made yet, one still open, all expired)
 * - caregiverNoExpense72h: the first caregiver joined 72+ hours ago and no caregiver has logged an expense since
 * - cashUnconfirmed48h: household cash given 48+ hours ago that its caregiver has not confirmed yet
 * - noCaregiver48hHouseholds: the same households as noCaregiver48h, oldest first (at most 20), so a Head can tell
 *   a test household from a real one without any name or contact: its age band, its invite state, whether an
 *   OWNER_EMAILS address runs it, its source code (only when 3+ households share it), and whether anything was recorded
 */
export function stalled(now = Date.now()) {
  const fams = db
    .prepare(
      `select f.id, f.created_at, f.source,
        exists(select 1 from cash c where c.family_id = f.id) or exists(select 1 from expense e where e.family_id = f.id) as recorded,
        (select min(m.created_at) from member m where m.family_id = f.id and m.role = 'caretaker') as joined_at,
        exists(select 1 from expense e join member m on m.id = e.member_id where e.family_id = f.id and m.role = 'caretaker') as logged,
        (select count(*) from invite i where i.family_id = f.id and i.role = 'caretaker') as invites,
        (select count(*) from invite i where i.family_id = f.id and i.role = 'caretaker' and i.expires_at > @now) as open_invites,
        exists(select 1 from cash c where c.family_id = f.id and c.ack_at is null and c.created_at <= @now - 2 * 86400000) as old_pending
       from family f where f.demo = 0`,
    )
    .all({ now }) as { id: string; created_at: number; source: string | null; recorded: number; joined_at: number | null; logged: number; invites: number; open_invites: number; old_pending: number }[];
  const waiting = fams.filter((f) => f.joined_at === null && f.created_at <= now - 2 * DAY);
  const owned = ownedFamilies();
  // Per-row sources only when 3+ real households share them, so a row can't be matched to a one-off link
  const perSource = new Map<string, number>();
  for (const f of fams) if (f.source) perSource.set(f.source, (perSource.get(f.source) ?? 0) + 1);
  return {
    noCaregiver48h: {
      total: waiting.length,
      noInvite: waiting.filter((f) => f.invites === 0).length,
      inviteOpen: waiting.filter((f) => f.open_invites > 0).length,
      inviteExpired: waiting.filter((f) => f.invites > 0 && f.open_invites === 0).length,
    },
    caregiverNoExpense72h: fams.filter((f) => f.joined_at !== null && f.joined_at <= now - 3 * DAY && !f.logged).length,
    cashUnconfirmed48h: fams.filter((f) => f.old_pending).length,
    noCaregiver48hHouseholds: [...waiting]
      .sort((a, b) => a.created_at - b.created_at)
      .slice(0, 20)
      .map((f) => ({
        age: ageBand(now - f.created_at),
        invite: f.invites === 0 ? "none" : f.open_invites > 0 ? "open" : "expired",
        owner: owned === null ? null : owned.has(f.id),
        source: f.source ? ((perSource.get(f.source) ?? 0) >= 3 ? shownRef(f.source) : "(few)") : null,
        recorded: !!f.recorded,
      })),
  };
}

/** A household's age as a band, not a day count, so the list doesn't date a sign-up. */
function ageBand(ms: number): "2-6d" | "7-13d" | "14d+" {
  return ms < 7 * DAY ? "2-6d" : ms < 14 * DAY ? "7-13d" : "14d+";
}

/** Ids of households where an employer's account email is in OWNER_EMAILS; null when that can't be told (no list, or no read). */
function ownedFamilies(): Set<string> | null {
  const list = (process.env.OWNER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return null;
  try {
    const rows = db
      .prepare(
        `select distinct m.family_id from member m join user u on u.id = m.user_id
         where m.role = 'admin' and lower(u.email) in (${list.map(() => "?").join(",")})`,
      )
      .all(...list) as { family_id: string }[];
    return new Set(rows.map((r) => r.family_id));
  } catch {
    return null;
  }
}

/**
 * Money adds up: rows that break the ledger's rules, counted over every household (demo ones too: the same code
 * writes them). Balances are summed from these rows on every read, so each count should be 0.
 * - otherHousehold: a cash, expense, salary/health record or pay slip that names a member of another household
 * - notPositive: a cash, expense or record amount of 0 or less (the app only accepts 1 to 10,000,000)
 * - confirmedByOther: money marked received whose standing confirmation was made by anyone but its caregiver
 * - historyOutsideHousehold: a history line whose author is a member of another household
 */
export function integrity() {
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const otherHousehold =
    n(`select count(*) as n from cash c where
        not exists(select 1 from member m where m.id = c.caretaker_id and m.family_id = c.family_id)
        or not exists(select 1 from member m where m.id = c.given_by and m.family_id = c.family_id)`) +
    n(`select count(*) as n from expense e where not exists(select 1 from member m where m.id = e.member_id and m.family_id = e.family_id)`) +
    n(`select count(*) as n from record r where
        (r.caretaker_id is not null and not exists(select 1 from member m where m.id = r.caretaker_id and m.family_id = r.family_id))
        or not exists(select 1 from member m where m.id = r.created_by and m.family_id = r.family_id)`) +
    n(`select count(*) as n from payslip p where not exists(select 1 from member m where m.id = p.member_id and m.family_id = p.family_id)`);
  const notPositive =
    n(`select count(*) as n from cash where amount <= 0`) + n(`select count(*) as n from expense where amount <= 0`) + n(`select count(*) as n from record where amount <= 0`);
  // The confirmation that stands now (the latest one, on a row still confirmed) must be the caregiver's own
  const latestAck = (table: "cash" | "record") =>
    n(`select count(*) as n from ${table} t where t.ack_at is not null and (
         select a.member_id from audit a where a.entity = '${table}' and a.entity_id = t.id and a.action = 'ack' order by a.at desc limit 1
       ) <> t.caretaker_id`);
  const confirmedByOther = latestAck("cash") + latestAck("record");
  const historyOutsideHousehold = n(
    `select count(*) as n from audit a where exists(select 1 from member m where m.id = a.member_id and m.family_id <> a.family_id)`,
  );
  return { otherHousehold, notPositive, confirmedByOther, historyOutsideHousehold };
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
