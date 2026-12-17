import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { householdBalance } from "@/lib/ctx";
import { dayKey } from "@/lib/format";
import {
  ackCash, addExpenseInstant, confirmCash, deleteCash, deleteExpense, giveCashInstant, updateCash, updateExpense,
} from "@/app/actions";
import { settle, timeAt } from "./fake";
import { as, count, form, household, member, type Person } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
});
afterEach(() => vi.useRealTimers());

type Cash = { id: string; caretaker_id: string; amount: number; note: string | null; created_by: string; created_at: number; ack_at: number | null; confirmed_at: number | null };
type Expense = { id: string; member_id: string; amount: number; category: string; note: string | null; spent_at: number };
const cashRows = (familyId: string) => db.prepare("select * from cash where family_id = ? order by rowid").all(familyId) as Cash[];
const expenseRows = (familyId: string) => db.prepare("select * from expense where family_id = ? order by rowid").all(familyId) as Expense[];
const cashById = (id: string) => db.prepare("select * from cash where id = ?").get(id) as Cash | undefined;
const expenseById = (id: string) => db.prepare("select * from expense where id = ?").get(id) as Expense | undefined;
const today = () => dayKey(Date.now());
const left = (familyId: string) => householdBalance(familyId).left;

/** Employer hands cash to the caretaker; the caretaker acknowledges it. Returns the cash id. */
async function handover(h: ReturnType<typeof household>, amount: number) {
  as(h.admin, h.familyId);
  await giveCashInstant(form({ who: h.caretaker.memberId, amount: String(amount) }));
  const c = cashRows(h.familyId).at(-1)!;
  as(h.caretaker, h.familyId);
  await ackCash(c.id);
  return c.id;
}
/** Employer hands cash and it is left waiting for the caretaker to acknowledge. */
async function pendingHandover(h: ReturnType<typeof household>, amount: number) {
  as(h.admin, h.familyId);
  await giveCashInstant(form({ who: h.caretaker.memberId, amount: String(amount) }));
  return cashRows(h.familyId).at(-1)!.id;
}
/** A caretaker records cash an employer gave her (counts at once, employer confirms later). */
async function selfRecorded(h: ReturnType<typeof household>, amount: number) {
  as(h.caretaker, h.familyId);
  await giveCashInstant(form({ who: h.admin.memberId, amount: String(amount) }));
  return cashRows(h.familyId).at(-1)!.id;
}
async function spend(p: Person, familyId: string, amount: string, extra: Record<string, string> = {}) {
  as(p, familyId);
  await addExpenseInstant(form({ amount, category: "food", ...extra }));
  return expenseRows(familyId).at(-1)!.id;
}
const edit = (id: string, amount: string, extra: Record<string, string> = {}) =>
  settle(updateExpense(id, form({ amount, category: "food", ...extra })));
const editCash = (id: string, amount: string, extra: Record<string, string> = {}) =>
  settle(updateCash(id, form({ amount, ...extra })));

describe("adding an expense", () => {
  it("a caretaker's new expense lowers the balance by exactly its amount", async () => {
    const h = household();
    await handover(h, 1000);
    await spend(h.caretaker, h.familyId, "260");
    expect(householdBalance(h.familyId)).toMatchObject({ spent: 260, left: 740 });
    expect(expenseRows(h.familyId)[0]).toMatchObject({ member_id: h.caretaker.memberId, amount: 260, category: "food" });
  });

  it("an employer can book an expense against a chosen caretaker, or against themselves", async () => {
    const h = household();
    await handover(h, 1000);
    await spend(h.admin, h.familyId, "100", { payer: h.caretaker.memberId });
    expect(left(h.familyId)).toBe(900);
    await spend(h.admin, h.familyId, "50", { payer: h.admin.memberId });
    // the household balance counts everyone's spending, but each row keeps its own payer
    expect(left(h.familyId)).toBe(850);
    expect(expenseRows(h.familyId).map((e) => e.member_id)).toEqual([h.caretaker.memberId, h.admin.memberId]);
  });

  it("rounds a decimal amount and ignores currency symbols and commas", async () => {
    const h = household();
    await spend(h.caretaker, h.familyId, "NT$1,250.4");
    expect(expenseRows(h.familyId)[0].amount).toBe(1250);
  });

  it("accepts the largest allowed amount and refuses one above it", async () => {
    const h = household();
    await spend(h.caretaker, h.familyId, "10000000");
    expect(expenseRows(h.familyId)).toHaveLength(1);
    await expect(spend(h.caretaker, h.familyId, "10000001")).rejects.toThrow("Bad amount");
    expect(expenseRows(h.familyId)).toHaveLength(1);
  });

  it("refuses zero, text, empty and a missing amount, and stores nothing", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    for (const amount of ["0", "0.4", "abc", "", "  "]) {
      await expect(addExpenseInstant(form({ amount, category: "food" }))).rejects.toThrow("Bad amount");
    }
    await expect(addExpenseInstant(form({ category: "food" }))).rejects.toThrow("Bad amount");
    expect(count("expense", "family_id = ?", h.familyId)).toBe(0);
  });

  it("an unknown category is stored as 'other'", async () => {
    const h = household();
    await spend(h.caretaker, h.familyId, "10", { category: "yacht" });
    expect(expenseRows(h.familyId)[0].category).toBe("other");
  });

  it("sending the same entry twice (a retry) adds it once", async () => {
    const h = household();
    const cid = "11111111-2222-4333-8444-555555555555";
    await spend(h.caretaker, h.familyId, "70", { cid });
    await spend(h.caretaker, h.familyId, "70", { cid });
    expect(expenseRows(h.familyId)).toHaveLength(1);
    expect(left(h.familyId)).toBe(-70);
  });

  it("a given day is kept; a day far in the future is ignored", async () => {
    const h = household();
    await spend(h.caretaker, h.familyId, "10", { date: "2026-12-03" });
    await spend(h.caretaker, h.familyId, "10", { date: "2027-06-01" });
    const [past, future] = expenseRows(h.familyId);
    expect(past.spent_at).toBe(Date.parse("2026-12-03T12:00:00+08:00"));
    expect(future.spent_at).toBe(Date.now());
  });
});

describe("editing an expense", () => {
  it("raising the amount lowers the balance by exactly the difference", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    expect(left(h.familyId)).toBe(700);
    as(h.caretaker, h.familyId);
    expect(await edit(id, "450")).toBe("/history");
    expect(left(h.familyId)).toBe(550);
  });

  it("lowering the amount gives the difference back", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.caretaker, h.familyId);
    await edit(id, "100");
    expect(left(h.familyId)).toBe(900);
    expect(expenseById(id)!.amount).toBe(100);
  });

  it("changes the category and note too", async () => {
    const h = household();
    const id = await spend(h.caretaker, h.familyId, "30");
    as(h.caretaker, h.familyId);
    await edit(id, "30", { category: "medicine", note: "  cough syrup " });
    expect(expenseById(id)).toMatchObject({ category: "medicine", note: "cough syrup" });
  });

  it("an employer can edit a caretaker's expense", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.admin, h.familyId);
    await edit(id, "320", { payer: h.caretaker.memberId });
    expect(left(h.familyId)).toBe(680);
    expect(expenseById(id)!.member_id).toBe(h.caretaker.memberId);
  });

  it("an employer can move an expense to themselves; the household total is unchanged", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.admin, h.familyId);
    await edit(id, "300", { payer: h.admin.memberId });
    expect(left(h.familyId)).toBe(700);
    expect(expenseById(id)!.member_id).toBe(h.admin.memberId);
  });

  it("an employer edit without a payer field keeps the original payer", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.admin, h.familyId);
    await edit(id, "310");
    expect(expenseById(id)!.member_id).toBe(h.caretaker.memberId);
    expect(left(h.familyId)).toBe(690);
  });

  it("an employer edit with a payer from another family or an unknown id keeps the original payer", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    const other = household("Other");
    as(h.admin, h.familyId);
    await edit(id, "310", { payer: other.caretaker.memberId });
    expect(expenseById(id)!.member_id).toBe(h.caretaker.memberId);
    await edit(id, "320", { payer: "no-such-member" });
    expect(expenseById(id)!.member_id).toBe(h.caretaker.memberId);
    expect(left(h.familyId)).toBe(680);
  });

  it("editing a removed caretaker's expense keeps her as the payer; only the amount difference moves the balance", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    db.prepare("update member set active = 0 where id = ?").run(h.caretaker.memberId);
    as(h.admin, h.familyId);
    // the form sends no payer, or the removed caretaker's own id (what the chips hold when she is not an option)
    await edit(id, "350");
    expect(expenseById(id)!.member_id).toBe(h.caretaker.memberId);
    expect(left(h.familyId)).toBe(650);
    await edit(id, "340", { payer: h.caretaker.memberId });
    expect(expenseById(id)!.member_id).toBe(h.caretaker.memberId);
    expect(left(h.familyId)).toBe(660);
  });

  it("an employer can still move an expense to another active caretaker", async () => {
    const h = household();
    await handover(h, 1000);
    const second = member(h.familyId, "caretaker", "second caretaker");
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.admin, h.familyId);
    await edit(id, "300", { payer: second.memberId });
    expect(expenseById(id)!.member_id).toBe(second.memberId);
    await edit(id, "300", { payer: h.admin.memberId });
    expect(expenseById(id)!.member_id).toBe(h.admin.memberId);
  });

  it("a caretaker cannot edit someone else's expense and nothing changes", async () => {
    const h = household();
    const other = member(h.familyId, "caretaker", "second caretaker");
    const id = await spend(other, h.familyId, "300");
    const before = expenseById(id);
    as(h.caretaker, h.familyId);
    expect(await edit(id, "1", { category: "daily", note: "x" })).toBe("/history");
    expect(expenseById(id)).toEqual(before);
  });

  it("refuses zero, text and huge amounts when editing, and keeps the old row", async () => {
    const h = household();
    const id = await spend(h.caretaker, h.familyId, "300");
    const before = expenseById(id);
    as(h.caretaker, h.familyId);
    for (const amount of ["0", "abc", "", "10000001"]) {
      await expect(updateExpense(id, form({ amount, category: "food" }))).rejects.toThrow("Bad amount");
    }
    await expect(updateExpense(id, form({ category: "food" }))).rejects.toThrow("Bad amount");
    expect(expenseById(id)).toEqual(before);
  });

  it("changing the date moves the expense, a future date leaves it where it was", async () => {
    const h = household();
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.caretaker, h.familyId);
    await edit(id, "300", { date: "2026-12-02" });
    expect(expenseById(id)!.spent_at).toBe(Date.parse("2026-12-02T12:00:00+08:00"));
    await edit(id, "300", { date: "2030-01-01" });
    expect(expenseById(id)!.spent_at).toBe(Date.parse("2026-12-02T12:00:00+08:00"));
  });

  it("editing a deleted expense changes nothing and does not bring it back", async () => {
    const h = household();
    const id = await spend(h.caretaker, h.familyId, "300");
    await settle(deleteExpense(id));
    expect(await edit(id, "999")).toBe("/history");
    expect(expenseById(id)).toBeUndefined();
    expect(left(h.familyId)).toBe(0);
  });
});

describe("deleting an expense", () => {
  it("the author's delete gives the exact amount back, and a second delete does nothing", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.caretaker, h.familyId);
    await settle(deleteExpense(id));
    expect(left(h.familyId)).toBe(1000);
    await settle(deleteExpense(id));
    expect(left(h.familyId)).toBe(1000);
    expect(expenseRows(h.familyId)).toHaveLength(0);
  });

  it("an employer can delete a caretaker's expense", async () => {
    const h = household();
    const id = await spend(h.caretaker, h.familyId, "300");
    as(h.admin, h.familyId);
    await settle(deleteExpense(id));
    expect(expenseById(id)).toBeUndefined();
  });

  it("a caretaker cannot delete another caretaker's expense", async () => {
    const h = household();
    const other = member(h.familyId, "caretaker", "second caretaker");
    const id = await spend(other, h.familyId, "300");
    as(h.caretaker, h.familyId);
    await settle(deleteExpense(id));
    expect(expenseById(id)).toMatchObject({ amount: 300 });
  });

  it("deleting goes to the given page, and an unknown id still goes there without error", async () => {
    const h = household();
    const id = await spend(h.caretaker, h.familyId, "10");
    expect(await settle(deleteExpense(id, "/history"))).toBe("/history");
    expect(await settle(deleteExpense("no-such-id", "/history"))).toBe("/history");
  });
});

describe("recording cash", () => {
  it("employer cash waits for acknowledgement, caretaker-recorded cash counts at once", async () => {
    const h = household();
    await pendingHandover(h, 500);
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 500, left: 0 });
    await selfRecorded(h, 200);
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 500, received: 200, left: 200 });
  });

  it("refuses zero, text and huge cash amounts, and stores nothing", async () => {
    const h = household();
    as(h.admin, h.familyId);
    for (const amount of ["0", "abc", "", "10000001"]) {
      await expect(giveCashInstant(form({ who: h.caretaker.memberId, amount }))).rejects.toThrow("Bad amount");
    }
    expect(cashRows(h.familyId)).toHaveLength(0);
  });
});

describe("editing cash", () => {
  it("an employer raising acknowledged cash puts the whole new amount back to waiting", async () => {
    const h = household();
    const id = await handover(h, 1000);
    as(h.admin, h.familyId);
    expect(await editCash(id, "1500", { date: today() })).toBe("/history");
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 1500, left: 0 });
    as(h.caretaker, h.familyId);
    await ackCash(id);
    expect(left(h.familyId)).toBe(1500);
  });

  it("an employer lowering acknowledged cash is counted again after the caretaker acknowledges", async () => {
    const h = household();
    const id = await handover(h, 1000);
    as(h.admin, h.familyId);
    await editCash(id, "400", { date: today() });
    as(h.caretaker, h.familyId);
    await ackCash(id);
    expect(left(h.familyId)).toBe(400);
  });

  it("saving cash with the same amount keeps it acknowledged and the balance unchanged", async () => {
    const h = household();
    const id = await handover(h, 1000);
    as(h.admin, h.familyId);
    await editCash(id, "1000", { note: "for market" });
    expect(cashById(id)).toMatchObject({ note: "for market", amount: 1000 });
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 0, left: 1000 });
  });

  it("a caretaker can change cash she recorded herself, and an employer must confirm it again", async () => {
    const h = household();
    const id = await selfRecorded(h, 1000);
    as(h.admin, h.familyId);
    await confirmCash(id);
    expect(cashById(id)!.confirmed_at).not.toBeNull();
    as(h.caretaker, h.familyId);
    await editCash(id, "800");
    expect(cashById(id)).toMatchObject({ amount: 800, confirmed_at: null });
    expect(left(h.familyId)).toBe(800);
  });

  it("a caretaker cannot change cash an employer gave her", async () => {
    const h = household();
    const id = await handover(h, 1000);
    const before = cashById(id);
    as(h.caretaker, h.familyId);
    expect(await editCash(id, "9999")).toBe("/history");
    expect(cashById(id)).toEqual(before);
    expect(left(h.familyId)).toBe(1000);
  });

  it("a caretaker cannot change cash another caretaker recorded", async () => {
    const h = household();
    const other = member(h.familyId, "caretaker", "second caretaker");
    as(other, h.familyId);
    await giveCashInstant(form({ who: h.admin.memberId, amount: "300" }));
    const id = cashRows(h.familyId).at(-1)!.id;
    const before = cashById(id);
    as(h.caretaker, h.familyId);
    await editCash(id, "1");
    expect(cashById(id)).toEqual(before);
  });

  it("refuses zero, text and huge amounts when editing cash, and keeps the old row", async () => {
    const h = household();
    const id = await handover(h, 1000);
    const before = cashById(id);
    as(h.admin, h.familyId);
    for (const amount of ["0", "abc", "", "10000001"]) {
      await expect(updateCash(id, form({ amount }))).rejects.toThrow("Bad amount");
    }
    expect(cashById(id)).toEqual(before);
  });

  it("moving the date moves the cash to that month; a future date is ignored", async () => {
    const h = household();
    const id = await handover(h, 1000);
    as(h.admin, h.familyId);
    await editCash(id, "1000", { date: "2026-11-20" });
    expect(householdBalance(h.familyId)).toMatchObject({ carry: 1000, received: 0, left: 1000 });
    await editCash(id, "1000", { date: "2031-01-01" });
    expect(householdBalance(h.familyId)).toMatchObject({ carry: 1000, received: 0 });
  });

  it("editing a deleted cash row changes nothing and does not bring it back", async () => {
    const h = household();
    const id = await handover(h, 1000);
    as(h.admin, h.familyId);
    await settle(deleteCash(id));
    expect(await editCash(id, "5")).toBe("/history");
    expect(cashById(id)).toBeUndefined();
    expect(left(h.familyId)).toBe(0);
  });
});

describe("confirming cash", () => {
  it("an employer confirms cash a caretaker recorded", async () => {
    const h = household();
    const id = await selfRecorded(h, 1000);
    as(h.admin, h.familyId);
    await confirmCash(id);
    expect(cashById(id)!.confirmed_at).toBe(Date.now());
    expect(left(h.familyId)).toBe(1000);
  });

  it("a caretaker cannot confirm, even her own entry", async () => {
    const h = household();
    const id = await selfRecorded(h, 1000);
    as(h.caretaker, h.familyId);
    expect(await settle(confirmCash(id))).toBe("/home");
    expect(cashById(id)!.confirmed_at).toBeNull();
  });

  it("confirming twice keeps the first confirmation time", async () => {
    const h = household();
    const id = await selfRecorded(h, 1000);
    as(h.admin, h.familyId);
    await confirmCash(id);
    const first = cashById(id)!.confirmed_at;
    timeAt("2026-12-11T12:00:00+08:00");
    await confirmCash(id);
    expect(cashById(id)!.confirmed_at).toBe(first);
  });

  it("confirming does not change the balance", async () => {
    const h = household();
    const id = await selfRecorded(h, 1000);
    const before = householdBalance(h.familyId);
    as(h.admin, h.familyId);
    await confirmCash(id);
    expect(householdBalance(h.familyId)).toEqual(before);
  });

  it("confirming an unknown or deleted id does nothing", async () => {
    const h = household();
    const id = await selfRecorded(h, 1000);
    as(h.admin, h.familyId);
    await settle(deleteCash(id));
    await confirmCash(id);
    await confirmCash("no-such-id");
    expect(cashRows(h.familyId)).toHaveLength(0);
  });
});

describe("deleting cash", () => {
  it("an employer's delete removes acknowledged cash from the balance by exactly its amount", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await handover(h, 600);
    expect(left(h.familyId)).toBe(1600);
    as(h.admin, h.familyId);
    await settle(deleteCash(id));
    expect(left(h.familyId)).toBe(1000);
  });

  it("an employer can delete cash that is still waiting, and it leaves the pending total", async () => {
    const h = household();
    const id = await pendingHandover(h, 700);
    await settle(deleteCash(id));
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 0, left: 0 });
  });

  it("a second delete of the same cash does nothing", async () => {
    const h = household();
    await handover(h, 1000);
    const id = await handover(h, 600);
    as(h.admin, h.familyId);
    await settle(deleteCash(id));
    await settle(deleteCash(id));
    expect(left(h.familyId)).toBe(1000);
  });

  it("a caretaker can delete her own unconfirmed entry, but not cash an employer gave her", async () => {
    const h = household();
    const given = await handover(h, 1000);
    const mine = await selfRecorded(h, 200);
    as(h.caretaker, h.familyId);
    await settle(deleteCash(given));
    expect(cashById(given)).toBeDefined();
    await settle(deleteCash(mine));
    expect(cashById(mine)).toBeUndefined();
    expect(left(h.familyId)).toBe(1000);
  });

  it("a caretaker cannot delete her own entry once an employer has confirmed it", async () => {
    const h = household();
    const id = await selfRecorded(h, 200);
    as(h.admin, h.familyId);
    await confirmCash(id);
    as(h.caretaker, h.familyId);
    await settle(deleteCash(id));
    expect(cashById(id)).toMatchObject({ amount: 200 });
  });

  it("deleting goes to the given page, and an unknown id still goes there without error", async () => {
    const h = household();
    const id = await pendingHandover(h, 100);
    expect(await settle(deleteCash(id, "/history"))).toBe("/history");
    expect(await settle(deleteCash("no-such-id", "/history"))).toBe("/history");
  });
});

describe("another household's rows cannot be reached by id", () => {
  async function two() {
    const a = household("A");
    const b = household("B");
    await handover(b, 5000);
    const own = await selfRecorded(b, 300);
    const exp = await spend(b.caretaker, b.familyId, "400");
    const snapshot = () => ({ cash: cashRows(b.familyId), expenses: expenseRows(b.familyId), balance: householdBalance(b.familyId) });
    return { a, b, own, exp, ids: cashRows(b.familyId).map((c) => c.id), snapshot };
  }

  it("an employer of another household cannot edit, confirm or delete its cash", async () => {
    const { a, ids, own, snapshot } = await two();
    const before = snapshot();
    as(a.admin, a.familyId);
    for (const id of ids) {
      expect(await editCash(id, "1")).toBe("/history");
      await confirmCash(id);
      await settle(deleteCash(id));
    }
    expect(cashById(own)!.confirmed_at).toBeNull();
    expect(snapshot()).toEqual(before);
  });

  it("an employer of another household cannot edit or delete its expenses", async () => {
    const { a, exp, snapshot } = await two();
    const before = snapshot();
    as(a.admin, a.familyId);
    expect(await edit(exp, "1", { payer: a.admin.memberId })).toBe("/history");
    await settle(deleteExpense(exp));
    expect(snapshot()).toEqual(before);
  });

  it("a caretaker of another household cannot edit or delete its rows", async () => {
    const { a, ids, exp, snapshot } = await two();
    const before = snapshot();
    as(a.caretaker, a.familyId);
    await edit(exp, "1");
    await settle(deleteExpense(exp));
    for (const id of ids) {
      await editCash(id, "1");
      await settle(deleteCash(id));
    }
    expect(snapshot()).toEqual(before);
  });

  it("a new expense by an employer cannot be booked against another household's caretaker", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, a.familyId);
    await addExpenseInstant(form({ amount: "100", category: "food", payer: b.caretaker.memberId }));
    expect(householdBalance(b.familyId).spent).toBe(0);
    expect(expenseRows(a.familyId)[0].member_id).toBe(a.admin.memberId);
  });

  it("an edit by an employer cannot move an expense onto another household's caretaker", async () => {
    const a = household("A");
    const b = household("B");
    const id = await spend(a.caretaker, a.familyId, "100");
    as(a.admin, a.familyId);
    await edit(id, "100", { payer: b.caretaker.memberId });
    expect(householdBalance(b.familyId).spent).toBe(0);
    expect(expenseById(id)!.member_id).not.toBe(b.caretaker.memberId);
  });
});
