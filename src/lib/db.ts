import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), ".data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

const SCHEMA = `
create table if not exists family (
  id text primary key,
  name text not null,
  currency text not null default 'TWD',
  created_at integer not null
);
create table if not exists member (
  id text primary key,
  family_id text not null references family(id),
  user_id text not null,
  role text not null check (role in ('admin','caretaker')),
  name text not null,
  active integer not null default 1,
  created_at integer not null
);
create index if not exists member_user on member(user_id);
create index if not exists member_family on member(family_id);
create table if not exists invite (
  code text primary key,
  family_id text not null references family(id),
  role text not null,
  created_by text not null,
  created_at integer not null,
  expires_at integer not null
);
create table if not exists cash (
  id text primary key,
  family_id text not null references family(id),
  caretaker_id text not null references member(id),
  amount integer not null,
  note text,
  given_by text not null references member(id),
  created_at integer not null,
  ack_at integer
);
create index if not exists cash_caretaker on cash(caretaker_id);
create table if not exists expense (
  id text primary key,
  family_id text not null references family(id),
  member_id text not null references member(id),
  amount integer not null,
  category text not null default 'food',
  note text,
  photo text,
  spent_at integer not null,
  created_at integer not null
);
create index if not exists expense_member on expense(member_id);
create table if not exists record (
  id text primary key,
  family_id text not null references family(id),
  caretaker_id text references member(id),
  kind text not null check (kind in ('salary','health','other')),
  amount integer not null,
  note text,
  photo text,
  date text not null,
  shared integer not null default 0,
  created_by text not null references member(id),
  created_at integer not null
);
create index if not exists record_family on record(family_id);
-- Every change to cash, expenses, records and members: who did what, with the row before and after (JSON)
create table if not exists audit (
  id text primary key,
  family_id text not null,
  member_id text not null,
  subject_id text, -- the caretaker this row is about (cash, expenses); she may see it
  entity text not null,
  entity_id text not null,
  action text not null,
  before text,
  after text,
  at integer not null
);
create index if not exists audit_family on audit(family_id, at);
create index if not exists audit_entity on audit(entity_id, at);
-- Devices that get notifications: a browser (web push) or the iOS app (APNs token)
create table if not exists push_sub (
  id text primary key,
  user_id text not null,
  kind text not null check (kind in ('web','apns')),
  endpoint text not null unique,
  keys text,
  lang text not null default 'en',
  created_at integer not null
);
create index if not exists push_sub_user on push_sub(user_id);
-- One-time codes that hand a sign-in made in Safari over to the iOS app (Google blocks sign-in inside app web views)
create table if not exists native_code (
  code text primary key,
  cookies text not null,
  expires_at integer not null
);
`;

function addColumn(d: Database.Database, table: string, col: string, def: string) {
  const cols = d.prepare(`pragma table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === col)) d.exec(`alter table ${table} add column ${col} ${def}`);
}

/**
 * Runs `fn` again while SQLite answers "busy", for up to 10 seconds. Two new connections switching the same
 * new file to WAL get "busy" at once, without SQLite waiting out busy_timeout, so that step needs retrying.
 */
function retryBusy(fn: () => void) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      return fn();
    } catch (e) {
      if (!String((e as { code?: unknown }).code).startsWith("SQLITE_BUSY") || Date.now() > deadline) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 + Math.random() * 60);
    }
  }
}

function open() {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const d = new Database(path.join(DATA_DIR, "app.db"));
  try {
    // Wait for a lock instead of failing at once: set before anything else, so the WAL switch and the
    // schema below wait their turn when another process opens the same file at the same moment.
    d.pragma("busy_timeout = 5000");
    retryBusy(() => d.pragma("journal_mode = WAL"));
    d.pragma("foreign_keys = ON");
    // One write transaction for the whole schema, taken up front: a second process waits, then finds
    // every table and column already there (addColumn checks first) instead of adding them twice.
    retryBusy(() => d.transaction(() => migrate(d)).immediate());
    return d;
  } catch (e) {
    d.close();
    throw e;
  }
}

function migrate(d: Database.Database) {
  d.exec(SCHEMA);
  addColumn(d, "family", "demo", "integer not null default 0");
  // Who typed the cash row in: a master (caretaker must ack) or the caretaker herself (a master confirms).
  addColumn(d, "cash", "created_by", "text");
  addColumn(d, "cash", "confirmed_at", "integer");
  // Notification choices, per person per family
  addColumn(d, "member", "notify_low", "integer not null default 1");
  addColumn(d, "member", "low_threshold", "integer not null default 1000");
  addColumn(d, "member", "notify_expense", "integer not null default 0");
  // Who typed the expense in (an employer may record one paid by a caretaker, or by themselves)
  addColumn(d, "expense", "created_by", "text");
  // A salary paid to a caretaker waits for her to confirm receipt, like household cash.
  // Salaries recorded before this existed count as already confirmed.
  const hadAck = (d.prepare("pragma table_info(record)").all() as { name: string }[]).some((c) => c.name === "ack_at");
  addColumn(d, "record", "ack_at", "integer");
  if (!hadAck) d.prepare("update record set ack_at = created_at where kind = 'salary' and caretaker_id is not null").run();
  addColumn(d, "member", "notify_cash", "integer not null default 0");
  // The family's e-invoice mobile barcode (手機條碼), shared by an employer so a caretaker can show it at checkout.
  // A typed code is drawn as a barcode; a screenshot of one is the fallback.
  addColumn(d, "family", "carrier", "text");
  addColumn(d, "family", "carrier_photo", "text");
  // Where the family came from: the first ?ref= / utm_source the employer arrived with (see src/proxy.ts)
  addColumn(d, "family", "source", "text");
  // Feature requests and problem reports from anyone using the app, with the reply and status they can follow.
  // Kept apart from the family (no foreign key), so they outlive a demo family.
  d.exec(`create table if not exists feedback (
    id text primary key,
    user_id text not null,
    family_id text,
    name text,
    body text not null,
    photo text,
    status text not null default 'new',
    reply text,
    created_at integer not null,
    updated_at integer not null
  );
  create index if not exists feedback_user on feedback(user_id);`);
  // Labs: experimental employer tools (checklist, bilingual salary slip). Off unless an employer turns it on.
  addColumn(d, "family", "labs", "integer not null default 0");
  // How a caretaker confirms money she received: one tap (default) or a signature drawn on screen
  addColumn(d, "family", "ack_mode", "text not null default 'tap'");
  // How the family gives household cash (lib/cash-model.ts); null: never asked
  addColumn(d, "family", "cash_model", "text");
  addColumn(d, "cash", "ack_sig", "text");
  addColumn(d, "record", "ack_sig", "text");
  // A salary payment: cash or bank transfer (the photo field holds an optional transfer screenshot)
  addColumn(d, "record", "method", "text");
  // A caretaker's key dates, set by an employer, so the checklist can work out due dates (YYYY-MM-DD)
  addColumn(d, "member", "arrival_date", "text");
  addColumn(d, "member", "contract_start", "text");
  addColumn(d, "member", "arc_expiry", "text");
  d.exec(`create table if not exists checklist_done (
    family_id text not null,
    member_id text not null,
    item_key text not null,
    period text not null,
    done_at integer not null,
    done_by text not null,
    primary key (family_id, member_id, item_key, period)
  );
  -- Bilingual salary slips: one per caretaker per month, the lines kept as JSON
  create table if not exists payslip (
    id text primary key,
    family_id text not null references family(id),
    member_id text not null references member(id),
    month text not null,
    lang text not null,
    data text not null,
    created_by text not null,
    created_at integer not null,
    updated_at integer not null,
    unique (member_id, month)
  );`);
  // Tap and save timings from real phones (components/speed.tsx): no user or family, only the screen and milliseconds
  d.exec(`create table if not exists rum (
    at integer not null,
    kind text not null,
    route text not null,
    ms integer not null
  );
  create index if not exists rum_at on rum(at);`);
  // Older demo data had sample notes on household cash that read like labels
  d.prepare("update cash set note = null where note in ('Next week', 'Groceries') and family_id in (select id from family where demo = 1)").run();
}

const g = globalThis as unknown as { __db?: Database.Database };

/** The database, opened (and its schema brought up to date) on first use, then kept for the life of the process. */
export function getDb(): Database.Database {
  return (g.__db ??= open());
}

/**
 * `db` opens the file on first use, not when this module is imported: `next build` imports it in many
 * workers at once, and they used to race to create the same new app.db ("database is locked").
 * It stands in for the real connection: every property and method is looked up on getDb().
 * `instanceof Database` and `"prepare" in db` (how Better Auth spots a better-sqlite3 database) answer
 * from the prototype, without opening anything.
 */
export const db: Database.Database = new Proxy(Object.create(Database.prototype) as Database.Database, {
  get(_target, prop) {
    const real = getDb();
    const value = Reflect.get(real, prop, real);
    return typeof value === "function" ? value.bind(real) : value;
  },
  set(_target, prop, value) {
    return Reflect.set(getDb(), prop, value);
  },
});

export const newId = () => crypto.randomUUID();
