import "server-only";
import { db, newId } from "./db";
import { today } from "./format";

const DAY = 24 * 3600 * 1000;

/** Demo households are deleted once they are this old (the privacy page promises 3 days). */
export const DEMO_MAX_AGE = 3 * DAY;

/**
 * Deletes demo households (family.demo = 1) older than DEMO_MAX_AGE, with every row in them. Real households
 * (demo = 0) are never selected. Returns how many were deleted. Runs when a demo starts and from the hourly timer.
 */
export function cleanupDemo(now = Date.now()): number {
  const old = db.prepare("select id from family where demo = 1 and created_at < ?").all(now - DEMO_MAX_AGE) as { id: string }[];
  const tx = db.transaction((ids: string[]) => {
    for (const id of ids) {
      // Children first: payslip references member and family (foreign keys are on)
      for (const t of ["audit", "cash", "expense", "record", "invite", "checklist_done", "payslip", "member"]) {
        db.prepare(`delete from ${t} where family_id = ?`).run(id);
      }
      db.prepare("delete from family where id = ? and demo = 1").run(id);
    }
  });
  tx(old.map((o) => o.id));
  return old.length;
}

let timer: ReturnType<typeof setInterval> | undefined;

/** Starts the hourly demo clean-up on the server (once per process), so 3 days holds even when nobody opens the demo. */
export function startDemoCleanup(every = 3600 * 1000) {
  if (timer) return;
  const run = () => {
    try {
      const n = cleanupDemo();
      if (n) console.log(`demo clean-up: deleted ${n} demo household(s) older than 3 days`);
    } catch (e) {
      console.error("demo clean-up failed", e instanceof Error ? e.message : e);
    }
  };
  run();
  timer = setInterval(run, every);
  timer.unref();
}

/**
 * Builds a sample family for a guest: two months of grocery cash and receipts,
 * one cash hand-over waiting for the caretaker, one the caretaker recorded herself,
 * and salary and healthcare records (one shared with the caretaker).
 */
export function seedDemo(userId: string, role: "admin" | "caretaker") {
  cleanupDemo();
  const now = Date.now();
  const fid = newId();
  const master = newId();
  const caretaker = newId();
  const ins = {
    cash: db.prepare(
      "insert into cash (id, family_id, caretaker_id, amount, note, given_by, created_by, created_at, ack_at, confirmed_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ),
    exp: db.prepare(
      "insert into expense (id, family_id, member_id, amount, category, note, photo, spent_at, created_at) values (?, ?, ?, ?, ?, ?, null, ?, ?)",
    ),
    rec: db.prepare(
      "insert into record (id, family_id, caretaker_id, kind, amount, note, photo, date, shared, created_by, created_at) values (?, ?, ?, ?, ?, ?, null, ?, ?, ?, ?)",
    ),
  };
  const dateAgo = (days: number) => new Date(now - days * DAY).toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });

  db.transaction(() => {
    // A sample e-invoice barcode. "/SAMPLE" is one character short of a real code, so it is nobody's and stores reject it.
    db.prepare("insert into family (id, name, created_at, demo, carrier) values (?, ?, ?, 1, ?)").run(fid, "Demo 陳家", now, "/SAMPLE");
    const m = db.prepare("insert into member (id, family_id, user_id, role, name, created_at) values (?, ?, ?, ?, ?, ?)");
    m.run(master, fid, role === "admin" ? userId : `demo:${newId()}`, "admin", "陳先生", now - 60 * DAY);
    m.run(caretaker, fid, role === "caretaker" ? userId : `demo:${newId()}`, "caretaker", "Siti", now - 60 * DAY);

    // Cash: two acknowledged hand-overs, one the caretaker recorded herself, one still waiting
    ins.cash.run(newId(), fid, caretaker, 5000, null, master, master, now - 38 * DAY, now - 38 * DAY + 3600e3, null);
    ins.cash.run(newId(), fid, caretaker, 5000, null, master, master, now - 8 * DAY, now - 8 * DAY + 600e3, null);
    ins.cash.run(newId(), fid, caretaker, 1000, "For medicine", master, caretaker, now - 3 * DAY, now - 3 * DAY, null);
    ins.cash.run(newId(), fid, caretaker, 3000, null, master, master, now - 2 * 3600e3, null, null);

    const exps: [number, number, string, string][] = [
      [36, 820, "food", "全聯 vegetables & fruit"],
      [33, 260, "daily", "Tissue, soap"],
      [30, 1150, "food", "Market: fish, pork"],
      [27, 180, "transport", "Taxi to clinic"],
      [24, 640, "food", "Rice, eggs"],
      [20, 450, "medicine", "Pharmacy"],
      [15, 930, "food", "全聯"],
      [7, 1240, "food", "Costco"],
      [5, 320, "daily", "Laundry detergent"],
      [3, 560, "medicine", "Vitamins"],
      [1, 410, "food", "Morning market"],
    ];
    for (const [d, amt, cat, note] of exps) ins.exp.run(newId(), fid, caretaker, amt, cat, note, now - d * DAY, now - d * DAY);

    ins.rec.run(newId(), fid, caretaker, "salary", 20000, "October salary", dateAgo(25), 1, master, now - 25 * DAY);
    ins.rec.run(newId(), fid, caretaker, "health", 850, "Health check", dateAgo(12), 1, master, now - 12 * DAY);
    ins.rec.run(newId(), fid, caretaker, "other", 1900, "Agency service fee", dateAgo(10), 0, master, now - 10 * DAY);
    ins.rec.run(newId(), fid, null, "other", 1000, "ARC renewal", today(), 0, master, now);
    // Sample salaries are already confirmed by the caretaker
    db.prepare("update record set ack_at = created_at where family_id = ? and kind = 'salary' and caretaker_id is not null").run(fid);
  })();
  return fid;
}
