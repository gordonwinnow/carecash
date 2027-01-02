import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { householdBalance } from "@/lib/ctx";
import { historyOf } from "@/lib/audit";
import { dayKey, monthKey, monthStart, movedDate } from "@/lib/format";
import {
  ackCash, addExpenseInstant, deleteCash, deleteExpense, giveCashInstant, removeMember, updateCash, updateExpense,
} from "@/app/actions";
import { settle, timeAt } from "./fake";
import { as, count, form, household, member } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
});
afterEach(() => vi.useRealTimers());

const cashOf = (caretakerId: string) =>
  db.prepare("select * from cash where caretaker_id = ? order by created_at").all(caretakerId) as { id: string; amount: number; ack_at: number | null }[];
const expenseIds = (memberId: string) => (db.prepare("select id from expense where member_id = ?").all(memberId) as { id: string }[]).map((r) => r.id);

/** Employer hands cash to the caretaker, and the caretaker acknowledges it. */
async function handover(h: ReturnType<typeof household>, amount: number) {
  as(h.admin, h.familyId);
  await giveCashInstant(form({ who: h.caretaker.memberId, amount: String(amount) }));
  const c = cashOf(h.caretaker.memberId).at(-1)!;
  as(h.caretaker, h.familyId);
  await ackCash(c.id);
  return c.id;
}

async function spend(p: { userId: string; memberId: string }, familyId: string, amount: number, date?: string) {
  as(p, familyId);
  await addExpenseInstant(form({ amount: String(amount), category: "food", ...(date && { date }) }));
}

describe("household balance: handovers in, expenses out", () => {
  it("starts at zero", () => {
    const h = household();
    expect(householdBalance(h.familyId)).toEqual({ carry: 0, received: 0, pending: 0, spent: 0, left: 0 });
  });

  it("counts employer cash only once the caretaker acknowledges it", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await giveCashInstant(form({ who: h.caretaker.memberId, amount: "5000" }));
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 5000, received: 0, left: 0 });

    as(h.caretaker, h.familyId);
    await ackCash(cashOf(h.caretaker.memberId)[0].id);
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 0, received: 5000, left: 5000 });
  });

  it("counts cash the caretaker records herself at once (an employer confirms later)", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await giveCashInstant(form({ who: h.admin.memberId, amount: "3000" }));
    expect(householdBalance(h.familyId)).toMatchObject({ received: 3000, pending: 0, left: 3000 });
  });

  it("subtracts expenses by anyone in the household, including the employer's own", async () => {
    const h = household();
    await handover(h, 5000);
    await spend(h.caretaker, h.familyId, 320);
    as(h.admin, h.familyId);
    await addExpenseInstant(form({ amount: "180", category: "daily", payer: h.admin.memberId }));
    expect(householdBalance(h.familyId)).toMatchObject({ received: 5000, spent: 500, left: 4500 });
  });

  it("rounds amounts and refuses zero, negative and absurd ones", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await addExpenseInstant(form({ amount: "99.6", category: "food" }));
    expect(householdBalance(h.familyId).spent).toBe(100);
    for (const amount of ["0", "abc", "", "20000000"]) {
      await expect(addExpenseInstant(form({ amount, category: "food" }))).rejects.toThrow("Bad amount");
    }
    expect(count("expense", "family_id = ?", h.familyId)).toBe(1);
  });

  it("refuses a negative amount instead of saving it as positive", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await expect(addExpenseInstant(form({ amount: "-50", category: "food" }))).rejects.toThrow("Bad amount");
  });

  it("refuses malformed amounts and stores nothing", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    for (const amount of ["5e3", "1-2", "--5", "abc", "1.2.3", "12abc"]) {
      await expect(addExpenseInstant(form({ amount, category: "food" }))).rejects.toThrow("Bad amount");
    }
    expect(expenseIds(h.caretaker.memberId)).toHaveLength(0);
  });

  it("accepts commas, a currency mark and surrounding spaces", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    for (const amount of ["1,200", "NT$300", " 50 "]) await addExpenseInstant(form({ amount, category: "food" }));
    const rows = db.prepare("select amount from expense where member_id = ? order by amount").all(h.caretaker.memberId) as { amount: number }[];
    expect(rows.map((r) => r.amount)).toEqual([50, 300, 1200]);
  });

  it("keeps counting cash and spending of a member who left", async () => {
    const h = household();
    await handover(h, 2000);
    await spend(h.caretaker, h.familyId, 500);
    as(h.admin, h.familyId);
    await removeMember(h.caretaker.memberId);
    expect(householdBalance(h.familyId)).toMatchObject({ left: 1500 });
  });
});

describe("edits, deletes and their history", () => {
  it("a changed amount on acknowledged cash must be acknowledged again, and the change is in the history", async () => {
    const h = household();
    const cashId = await handover(h, 5000);
    as(h.admin, h.familyId);
    expect(await settle(updateCash(cashId, form({ amount: "4000", date: dayKey(Date.now()) })))).toBe("/history");
    expect(householdBalance(h.familyId)).toMatchObject({ left: 0, pending: 4000 });

    as(h.caretaker, h.familyId);
    await ackCash(cashId);
    expect(householdBalance(h.familyId)).toMatchObject({ left: 4000, pending: 0 });

    const hist = historyOf(cashId, { id: h.caretaker.memberId, role: "caretaker", family_id: h.familyId });
    expect(hist.map((r) => r.action)).toEqual(["ack", "update", "ack", "create"]);
    const upd = hist.find((r) => r.action === "update")!;
    expect(JSON.parse(upd.before!)).toMatchObject({ amount: 5000 });
    expect(JSON.parse(upd.after!)).toMatchObject({ amount: 4000 });
  });

  it("an edited expense amount changes the balance; a deleted one gives the money back", async () => {
    const h = household();
    await handover(h, 1000);
    await spend(h.caretaker, h.familyId, 300);
    const [id] = expenseIds(h.caretaker.memberId);
    as(h.caretaker, h.familyId);
    await settle(updateExpense(id, form({ amount: "350", category: "food", date: dayKey(Date.now()) })));
    expect(householdBalance(h.familyId).left).toBe(650);
    await settle(deleteExpense(id));
    expect(householdBalance(h.familyId).left).toBe(1000);
    const hist = historyOf(id, { id: h.admin.memberId, role: "admin", family_id: h.familyId });
    expect(hist.map((r) => r.action)).toEqual(["delete", "update", "create"]);
  });

  it("a caretaker cannot change or delete another person's expense", async () => {
    const h = household();
    const other = member(h.familyId, "caretaker", "second caretaker");
    await spend(other, h.familyId, 300);
    const [id] = expenseIds(other.memberId);
    as(h.caretaker, h.familyId);
    expect(await settle(updateExpense(id, form({ amount: "1", category: "food" })))).toBe("/history");
    await settle(deleteExpense(id));
    expect(householdBalance(h.familyId).spent).toBe(300);
  });

  it("a caretaker cannot acknowledge cash meant for a second caretaker in the same household", async () => {
    const h = household();
    const second = member(h.familyId, "caretaker", "second caretaker");
    as(h.admin, h.familyId);
    await giveCashInstant(form({ who: second.memberId, amount: "1000" }));
    as(h.caretaker, h.familyId);
    await ackCash(cashOf(second.memberId)[0].id);
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 1000, left: 0 });
  });

  it("a caretaker may delete cash she recorded herself only until an employer confirms it", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await giveCashInstant(form({ who: h.admin.memberId, amount: "1000" }));
    await giveCashInstant(form({ who: h.admin.memberId, amount: "2000" }));
    const [a, b] = cashOf(h.caretaker.memberId);
    db.prepare("update cash set confirmed_at = ? where id = ?").run(Date.now(), b.id);
    await settle(deleteCash(a.id));
    await settle(deleteCash(b.id));
    expect(cashOf(h.caretaker.memberId).map((c) => c.amount)).toEqual([2000]);
  });
});

describe("one household cannot touch another", () => {
  it("balances are separate", async () => {
    const a = household("A");
    const b = household("B");
    await handover(a, 5000);
    await spend(b.caretaker, b.familyId, 700);
    expect(householdBalance(a.familyId).left).toBe(5000);
    expect(householdBalance(b.familyId).left).toBe(-700);
  });

  it("cash cannot be given to a member of another household", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, a.familyId);
    await expect(giveCashInstant(form({ who: b.caretaker.memberId, amount: "1000" }))).rejects.toThrow("Unknown member");
    expect(count("cash", "family_id in (?, ?)", a.familyId, b.familyId)).toBe(0);
  });

  it("an employer cannot edit or delete another household's entries", async () => {
    const a = household("A");
    const b = household("B");
    await handover(b, 5000);
    await spend(b.caretaker, b.familyId, 400);
    const [expenseId] = expenseIds(b.caretaker.memberId);
    const [cash] = cashOf(b.caretaker.memberId);

    as(a.admin, a.familyId);
    await settle(updateExpense(expenseId, form({ amount: "1", category: "food" })));
    await settle(deleteExpense(expenseId));
    await settle(updateCash(cash.id, form({ amount: "1" })));
    await settle(deleteCash(cash.id));
    expect(householdBalance(b.familyId)).toMatchObject({ received: 5000, spent: 400, left: 4600 });
  });

  it("a caretaker cannot acknowledge cash meant for another household's caretaker", async () => {
    const a = household("A");
    const b = household("B");
    as(b.admin, b.familyId);
    await giveCashInstant(form({ who: b.caretaker.memberId, amount: "1000" }));
    as(a.caretaker, a.familyId);
    await ackCash(cashOf(b.caretaker.memberId)[0].id);
    expect(householdBalance(b.familyId)).toMatchObject({ pending: 1000, left: 0 });
  });

  it("picking another household in the fid cookie falls back to one's own", async () => {
    const a = household("A");
    const b = household("B");
    as(a.caretaker, b.familyId);
    await addExpenseInstant(form({ amount: "100", category: "food" }));
    expect(householdBalance(a.familyId).spent).toBe(100);
    expect(householdBalance(b.familyId).spent).toBe(0);
  });
});

describe("the month window (Taiwan time)", () => {
  it("the month starts at midnight in Taipei, even while it is still last month in UTC", () => {
    timeAt("2026-11-30T23:30:00Z"); // 07:30 on Dec 1 in Taipei
    expect(monthStart()).toBe(Date.parse("2026-12-01T00:00:00+08:00"));
    timeAt("2026-12-31T23:59:00+08:00");
    expect(monthStart()).toBe(Date.parse("2026-12-01T00:00:00+08:00"));
    timeAt("2027-01-01T00:00:00+08:00");
    expect(monthStart()).toBe(Date.parse("2027-01-01T00:00:00+08:00"));
  });

  it("on the 1st the month total is $0 and the money left is unchanged", async () => {
    const h = household();
    timeAt("2026-11-20T10:00:00+08:00");
    await handover(h, 5000);
    timeAt("2026-11-30T21:00:00+08:00");
    await spend(h.caretaker, h.familyId, 300);
    timeAt("2026-12-01T00:30:00+08:00");
    expect(householdBalance(h.familyId)).toEqual({ carry: 4700, received: 0, pending: 0, spent: 0, left: 4700 });

    await spend(h.caretaker, h.familyId, 200);
    expect(householdBalance(h.familyId)).toMatchObject({ spent: 200, left: 4500 });
  });

  it("spending at 23:59 on the last day in Taipei counts for that month, at 00:00 on the 1st for the new one", async () => {
    const h = household();
    timeAt("2026-12-05T10:00:00+08:00");
    await handover(h, 5000);
    timeAt("2026-12-31T23:59:00+08:00");
    await spend(h.caretaker, h.familyId, 120);
    expect(householdBalance(h.familyId).spent).toBe(120);
    timeAt("2027-01-01T00:00:00+08:00");
    await spend(h.caretaker, h.familyId, 80);
    expect(householdBalance(h.familyId)).toMatchObject({ spent: 80, left: 4800 });
  });

  it("the month total on home equals this month's spending on the 紀錄 page (expenses grouped by Taiwan month)", async () => {
    const h = household();
    timeAt("2026-12-05T10:00:00+08:00");
    await handover(h, 9000);
    timeAt("2026-12-31T22:00:00+08:00");
    await spend(h.caretaker, h.familyId, 300);
    timeAt("2027-01-02T09:00:00+08:00");
    await spend(h.caretaker, h.familyId, 450);
    await spend(h.admin, h.familyId, 250);
    const rows = db.prepare("select amount, spent_at from expense where family_id = ?").all(h.familyId) as { amount: number; spent_at: number }[];
    const thisMonth = rows.filter((r) => monthKey(r.spent_at) === monthKey(Date.now())).reduce((a, r) => a + r.amount, 0);
    expect(thisMonth).toBe(700);
    expect(householdBalance(h.familyId).spent).toBe(thisMonth);
  });

  it("cash acknowledged this month is 'received'; last month's is in the carry-over", async () => {
    const h = household();
    timeAt("2026-11-15T10:00:00+08:00");
    await handover(h, 1000);
    timeAt("2026-12-02T10:00:00+08:00");
    await handover(h, 2000);
    expect(householdBalance(h.familyId)).toMatchObject({ carry: 1000, received: 2000, left: 3000 });
  });

  it("the month line counts the whole month, not only the last 7 days", async () => {
    const h = household();
    timeAt("2026-12-01T12:00:00+08:00");
    await spend(h.caretaker, h.familyId, 100);
    timeAt("2026-12-20T12:00:00+08:00");
    await spend(h.caretaker, h.familyId, 40);
    expect(householdBalance(h.familyId)).not.toHaveProperty("week");
    expect(householdBalance(h.familyId)).toMatchObject({ spent: 140 });
  });

  it("moving an expense back to last month moves it out of this month's total", async () => {
    const h = household();
    await spend(h.caretaker, h.familyId, 250);
    const [id] = expenseIds(h.caretaker.memberId);
    as(h.caretaker, h.familyId);
    await settle(updateExpense(id, form({ amount: "250", category: "food", date: "2026-11-28" })));
    expect(householdBalance(h.familyId)).toMatchObject({ carry: -250, spent: 0, left: -250 });
  });

  it("an expense dated by day is saved at noon Taipei that day; future days are refused", () => {
    const now = Date.now();
    expect(movedDate("2026-12-03", now)).toBe(Date.parse("2026-12-03T12:00:00+08:00"));
    expect(movedDate(dayKey(now), now)).toBe(now);
    expect(movedDate("2026-12-25", now)).toBe(now);
    expect(movedDate("not a date", now)).toBe(now);
  });
});
