import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { householdBalance } from "@/lib/ctx";
import { integrity } from "@/lib/metrics";
import * as actions from "@/app/actions";
import { Redirect, settle, timeAt } from "./fake";
import { as, form, household, type Person, type Seeded } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

/**
 * Seeded random inputs to every server action, as an employer and as a caregiver of a seeded household.
 * An action may redirect, return, or refuse with one of its own plain errors; nothing else may escape,
 * and afterwards the database still holds together. A failing case prints its seed and case number.
 */

const SEED = 0x5eed2026;
const CASES = 300;

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const pick = <T,>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const STRINGS = [
  "", " ", "\t\n", "\u0000", "a\u0000b", "x".repeat(10_000), "中文字串", "🙂👨‍👩‍👧", "‮​", "'; drop table cash; --",
  "\" or 1=1 --", "%s%n", "<script>", "null", "undefined", "true", "[]", "{}", "NT$", "元", "../../etc", "\ud800",
];
const NUMBERS = [
  "0", "-0", "-1", "-50", "1", "120", "1e309", "-1e309", "NaN", "Infinity", "-Infinity", "1,000", "1,5", "3.5", "0.4", "0.5",
  "10000000", "10000001", "99999999999999999999", "1e3", "0x10", " 42 ", "NT$ 300", "300元", "$1,234.56", "٣٠٠", "１２３", "",
];
const DATES = [
  "", "2026-02-31", "0000-01-01", "99999-01-01", "2026-13-01", "2026-12-10", "2026-12-09", "2027-01-01", "1970-01-01", "2026-1-1",
  "not a date", "2026-12-10T00:00", "2026-00-00", "2026-11", "2026-12", "9999-12-31",
];
const FIELDS = [
  "amount", "note", "date", "who", "category", "cid", "payer", "kind", "caretaker", "method", "shared", "name", "model", "first",
  "code", "body", "status", "reply", "member", "month", "lang", "base", "overtime", "overtimeNote", "otherPay", "nhi",
  "otherDeduct", "otherDeductNote", "paidDate", "record", "arrival_date", "contract_start", "arc_expiry",
];
const ENUMS = [
  "food", "daily", "transport", "medicine", "other", "salary", "health", "admin", "caretaker", "tap", "signature", "transfer",
  "cash", "bank", "zh", "en", "id", "vi", "new", "done", "unsure", "1", "on",
];

type World = { a: Seeded; b: Seeded; ids: () => string[]; mine: () => string[] };

function world(): World {
  for (const t of ["audit", "payslip", "checklist_done", "record", "expense", "cash", "invite", "feedback", "push_sub", "member", "family"])
    db.exec(`delete from ${t}`);
  const a = household("A");
  const b = household("B");
  db.prepare("update family set labs = 1 where id in (?, ?)").run(a.familyId, b.familyId);
  const ids = () => {
    const col = (sql: string) => (db.prepare(sql).all() as { id: string }[]).map((r) => r.id);
    return [
      ...col("select id from member"), ...col("select id from cash"), ...col("select id from expense"), ...col("select id from record"),
      ...col("select code as id from invite"), ...col("select id from family"), ...col("select id from feedback"),
      "", "nope", "00000000-0000-4000-8000-000000000000", crypto.randomUUID(),
    ];
  };
  // Real ids in household A, the one the fuzzed person belongs to
  const mine = () =>
    (db
      .prepare("select id from member where family_id = @f union all select id from cash where family_id = @f union all select id from expense where family_id = @f union all select id from record where family_id = @f")
      .all({ f: a.familyId }) as { id: string }[]).map((x) => x.id);
  return { a, b, ids, mine };
}

/** Some real rows in both households, so ids of each side exist to aim at. */
async function fill(w: World) {
  for (const h of [w.a, w.b]) {
    as(h.admin, h.familyId);
    await settle(actions.giveCashInstant(form({ who: h.caretaker.memberId, amount: "3000" })));
    await settle(actions.addRecord(form({ kind: "salary", caretaker: h.caretaker.memberId, amount: "20000" })));
    await actions.createInvite("caretaker");
    as(h.caretaker, h.familyId);
    const cash = db.prepare("select id from cash where family_id = ?").get(h.familyId) as { id: string };
    await settle(actions.ackCash(cash.id));
    await settle(actions.addExpenseInstant(form({ amount: "250", category: "food" })));
    await settle(actions.giveCashInstant(form({ who: h.admin.memberId, amount: "500" })));
  }
}

const ID_FIELDS = new Set(["who", "payer", "caretaker", "member", "id"]);
const GOOD_AMOUNTS = ["1", "250", "3,000", "NT$ 99", "120.5", "10000000"];

function value(r: Rand, w: World, key: string): string {
  // Lean toward input a screen could send, so the deeper paths run too
  if (ID_FIELDS.has(key) && r() < 0.5) return pick(r, w.mine());
  if (key === "amount" && r() < 0.5) return pick(r, GOOD_AMOUNTS);
  if ((key === "date" || key === "paidDate") && r() < 0.3) return pick(r, ["2026-12-01", "2026-11-30", "2026-12-10"]);
  const roll = r();
  if (roll < 0.25) return pick(r, STRINGS);
  if (roll < 0.45) return pick(r, NUMBERS);
  if (roll < 0.6) return pick(r, DATES);
  if (roll < 0.8) return pick(r, w.ids());
  if (roll < 0.9) return pick(r, ENUMS);
  if (key === "month" || key === "period") return pick(r, ["2026-12", "2026-13", "0000-00", "2026-1", "99999-12"]);
  return String.fromCodePoint(...Array.from({ length: 1 + Math.floor(r() * 30) }, () => Math.floor(r() * 0x10ffff) % 0xd800));
}

function randomForm(r: Rand, w: World) {
  const fd = new FormData();
  for (const k of FIELDS) if (r() < 0.5) fd.set(k, value(r, w, k));
  if (r() < 0.2) fd.set(`extra_${Math.floor(r() * 100)}`, value(r, w, "extra"));
  return fd;
}

const arg = (r: Rand, w: World) => (r() < 0.05 ? (undefined as unknown as string) : value(r, w, "id"));
const role = (r: Rand) => pick(r, ["admin", "caretaker", "", "owner", "ADMIN"]) as "admin" | "caretaker";
const anything = (r: Rand, w: World): unknown =>
  pick(r, [undefined, null, 0, -1, NaN, Infinity, 1e309, true, false, "", value(r, w, "x"), {}, [], { a: 1 }]);

type Call = (r: Rand, w: World) => Promise<unknown>;
const CALLS: Record<string, Call> = {
  createFamily: (r, w) => actions.createFamily(randomForm(r, w)),
  chooseCashModel: (r, w) => actions.chooseCashModel(randomForm(r, w)),
  createInvite: (r) => actions.createInvite(role(r)),
  joinFamily: (r, w) => actions.joinFamily(arg(r, w), randomForm(r, w)),
  changeRole: (r, w) => actions.changeRole(arg(r, w), role(r)),
  deleteEmptyFamily: () => actions.deleteEmptyFamily(),
  switchFamily: (r, w) => actions.switchFamily(arg(r, w)),
  renameMe: (r, w) => actions.renameMe(randomForm(r, w)),
  removeMember: (r, w) => actions.removeMember(arg(r, w)),
  giveCash: (r, w) => actions.giveCash(randomForm(r, w)),
  giveCashInstant: (r, w) => actions.giveCashInstant(randomForm(r, w)),
  updateCash: (r, w) => actions.updateCash(arg(r, w), randomForm(r, w)),
  setAckMode: (r) => actions.setAckMode(pick(r, ["tap", "signature", "", "x"]) as "tap"),
  ackCash: (r, w) => actions.ackCash(arg(r, w), r() < 0.3 ? "data:image/png;base64,AAAA" : arg(r, w)),
  confirmCash: (r, w) => actions.confirmCash(arg(r, w)),
  deleteCash: (r, w) => actions.deleteCash(arg(r, w), r() < 0.5 ? undefined : "/history"),
  startDemo: (r) => actions.startDemo(role(r)),
  addExpense: (r, w) => actions.addExpense(randomForm(r, w)),
  addExpenseInstant: (r, w) => actions.addExpenseInstant(randomForm(r, w)),
  updateExpense: (r, w) => actions.updateExpense(arg(r, w), randomForm(r, w)),
  deleteExpense: (r, w) => actions.deleteExpense(arg(r, w), r() < 0.5 ? undefined : "/history"),
  addRecord: (r, w) => actions.addRecord(randomForm(r, w)),
  updateRecord: (r, w) => actions.updateRecord(arg(r, w), randomForm(r, w)),
  toggleShare: (r, w) => actions.toggleShare(arg(r, w)),
  ackRecord: (r, w) => actions.ackRecord(arg(r, w), r() < 0.3 ? "data:image/png;base64,AAAA" : arg(r, w)),
  deleteRecord: (r, w) => actions.deleteRecord(arg(r, w), r() < 0.5 ? undefined : "/more"),
  saveNotify: (r, w) =>
    actions.saveNotify({
      notify_low: anything(r, w), low_threshold: pick(r, [anything(r, w), value(r, w, "n")]),
      notify_expense: anything(r, w), notify_cash: anything(r, w),
    } as never),
  addDevice: (r, w) =>
    actions.addDevice(
      r() < 0.5
        ? { kind: "web", endpoint: value(r, w, "e"), keys: { p256dh: value(r, w, "k"), auth: value(r, w, "k") } }
        : { kind: "apns", token: pick(r, ["ab".repeat(16), "zz".repeat(20), value(r, w, "t")]) },
    ),
  removeDevice: (r, w) => actions.removeDevice(arg(r, w)),
  saveCarrier: (r, w) => {
    const fd = randomForm(r, w);
    if (r() < 0.5) fd.set("code", pick(r, ["/ABC1234", "/abc.+-1", "ABC1234", "/" + value(r, w, "c").slice(0, 7), ""]));
    return actions.saveCarrier(fd);
  },
  removeCarrier: () => actions.removeCarrier(),
  sendFeedback: (r, w) => actions.sendFeedback(randomForm(r, w)),
  reviewFeedback: (r, w) => actions.reviewFeedback(arg(r, w), randomForm(r, w)),
  setLabs: (r, w) => actions.setLabs(anything(r, w) as boolean),
  saveCaretakerDates: (r, w) => actions.saveCaretakerDates(arg(r, w), randomForm(r, w)),
  toggleChecklist: (r, w) => actions.toggleChecklist(arg(r, w), pick(r, ["payslip", "nhi", value(r, w, "k")]), value(r, w, "period")),
  savePayslip: (r, w) => {
    const fd = randomForm(r, w);
    if (r() < 0.6) {
      fd.set("member", pick(r, [w.a.caretaker.memberId, w.b.caretaker.memberId]));
      fd.set("month", pick(r, ["2026-12", "2026-11", "2026-13"]));
      fd.set("lang", pick(r, ["zh", "en", "id", "vi", "xx"]));
    }
    return actions.savePayslip(fd);
  },
};

/** The plain refusals actions throw on purpose for input a real screen never sends. */
const REFUSALS = new Set([
  "Bad amount", "Unknown member", "Bad role", "No invites in the demo", "Signature required", "Bad device", "Bad code", "Bad slip",
  "Not allowed", "Bad status",
]);

function check(w: World) {
  const problems: string[] = [];
  const fk = db.prepare("pragma foreign_key_check").all();
  if (fk.length) problems.push(`foreign_key_check: ${JSON.stringify(fk).slice(0, 300)}`);
  const ints = integrity();
  if (Object.values(ints).some((n) => n !== 0)) problems.push(`integrity: ${JSON.stringify(ints)}`);
  for (const h of [w.a, w.b]) {
    const left = householdBalance(h.familyId).left;
    if (!Number.isInteger(left)) problems.push(`balance not a finite integer: ${left}`);
  }
  return problems;
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
});
afterAll(() => vi.useRealTimers());

describe("server actions under random input", () => {
  // Every exported action is listed above (a new export fails here until it is added)
  it("covers every exported action", () => {
    const exported = Object.keys(actions).filter((k) => typeof (actions as Record<string, unknown>)[k] === "function");
    expect(exported.filter((k) => !(k in CALLS)).sort()).toEqual([]);
  });

  for (const [name, call] of Object.entries(CALLS)) {
    it(`${name}: ${CASES} cases never crash or break the ledger`, async () => {
      const w = world();
      await fill(w);
      const r = mulberry32(SEED ^ [...name].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0), 7));
      const failures: string[] = [];
      for (let i = 0; i < CASES && failures.length < 5; i++) {
        const who: Person = r() < 0.5 ? w.a.admin : w.a.caretaker;
        as(who, w.a.familyId);
        try {
          await settle(call(r, w));
        } catch (e) {
          const plain = e instanceof Error && e.constructor === Error && REFUSALS.has(e.message);
          if (!plain && !(e instanceof Redirect))
            failures.push(`case ${i} as ${who === w.a.admin ? "employer" : "caregiver"}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
        }
        for (const p of check(w)) failures.push(`case ${i}: ${p}`);
      }
      expect(failures, `seed ${SEED}, action ${name}`).toEqual([]);
    });
  }
});
