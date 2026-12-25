import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import { householdBalance } from "@/lib/ctx";
import { historyOf } from "@/lib/audit";
import { ackCash, addExpense, addRecord, deleteRecord, giveCash } from "@/app/actions";
import { fake, settle, timeAt } from "./fake";
import { as, count, form, household, member, type Person, type Seeded } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
});
afterEach(() => vi.useRealTimers());

type Cash = { id: string; family_id: string; caretaker_id: string; amount: number; given_by: string; created_by: string; ack_at: number | null; confirmed_at: number | null };
type Expense = { id: string; family_id: string; member_id: string; amount: number; category: string; created_by: string };
const cashIn = (familyId: string) => db.prepare("select * from cash where family_id = ? order by created_at").all(familyId) as Cash[];
const expensesIn = (familyId: string) => db.prepare("select * from expense where family_id = ? order by created_at").all(familyId) as Expense[];
const recordsIn = (familyId: string) => (db.prepare("select id from record where family_id = ?").all(familyId) as { id: string }[]).map((r) => r.id);

/** A household where only the employer has joined so far. */
function employerOnly(name = "Family") {
  const familyId = newId();
  db.prepare("insert into family (id, name, created_at) values (?, ?, ?)").run(familyId, name, Date.now());
  return { familyId, admin: member(familyId, "admin") };
}

/** The same person also joins a second household. */
function alsoIn(p: Person, familyId: string, role: "admin" | "caretaker"): Person {
  const memberId = newId();
  db.prepare("insert into member (id, family_id, user_id, role, name, created_at) values (?, ?, ?, ?, ?, ?)").run(memberId, familyId, p.userId, role, role, Date.now());
  return { userId: p.userId, memberId };
}

async function salary(h: Seeded, amount = "20000") {
  as(h.admin, h.familyId);
  await settle(addRecord(form({ kind: "salary", caretaker: h.caretaker.memberId, amount, date: "2026-12-05" })));
  return recordsIn(h.familyId).at(-1)!;
}

describe("giving cash from the form", () => {
  it("an employer gives cash to the caretaker picked; it counts once she acknowledges it", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await settle(giveCash(form({ who: h.caretaker.memberId, amount: "5000", note: "December" })))).toBe("/home");
    const [c] = cashIn(h.familyId);
    expect(c).toMatchObject({ caretaker_id: h.caretaker.memberId, amount: 5000, given_by: h.admin.memberId, created_by: h.admin.memberId, ack_at: null });
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 5000, left: 0 });

    as(h.caretaker, h.familyId);
    await ackCash(c.id);
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 0, received: 5000, left: 5000 });
  });

  it("with two caretakers, the cash goes to the one picked", async () => {
    const h = household();
    const second = member(h.familyId, "caretaker", "second caretaker");
    as(h.admin, h.familyId);
    await settle(giveCash(form({ who: second.memberId, amount: "1200" })));
    expect(cashIn(h.familyId).map((c) => c.caretaker_id)).toEqual([second.memberId]);
  });

  it("with no caregiver yet, the employer's cash goes into their own pot and counts at once", async () => {
    const h = employerOnly();
    as(h.admin, h.familyId);
    expect(await settle(giveCash(form({ who: h.admin.memberId, amount: "3000" })))).toBe("/home");
    const [c] = cashIn(h.familyId);
    expect(c).toMatchObject({ caretaker_id: h.admin.memberId, given_by: h.admin.memberId, amount: 3000 });
    expect(c.ack_at).not.toBeNull();
    expect(c.confirmed_at).not.toBeNull();
    expect(householdBalance(h.familyId)).toMatchObject({ received: 3000, pending: 0, left: 3000 });
  });

  it("a caretaker records cash an employer handed her, and it counts at once", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await settle(giveCash(form({ who: h.admin.memberId, amount: "2000" })));
    const [c] = cashIn(h.familyId);
    expect(c).toMatchObject({ caretaker_id: h.caretaker.memberId, given_by: h.admin.memberId, confirmed_at: null });
    expect(householdBalance(h.familyId)).toMatchObject({ received: 2000, left: 2000 });
  });

  it("moves the balance by exactly the amount, on top of what is there", async () => {
    const h = employerOnly();
    as(h.admin, h.familyId);
    await settle(giveCash(form({ who: h.admin.memberId, amount: "1000" })));
    await settle(giveCash(form({ who: h.admin.memberId, amount: "2,345" })));
    expect(householdBalance(h.familyId).left).toBe(3345);
  });

  it("rounds a decimal amount to whole money", async () => {
    const h = employerOnly();
    as(h.admin, h.familyId);
    await settle(giveCash(form({ who: h.admin.memberId, amount: "99.6" })));
    await settle(giveCash(form({ who: h.admin.memberId, amount: "100.4" })));
    expect(cashIn(h.familyId).map((c) => c.amount)).toEqual([100, 100]);
  });

  it("refuses zero, negative, non-numeric and huge amounts and stores nothing", async () => {
    const h = household();
    as(h.admin, h.familyId);
    for (const amount of ["0", "0.4", "-50", "-0", "abc", "", "5e3", "1.2.3", "12abc", "Infinity", "NaN", "10000001", "99999999999999999999"]) {
      await expect(giveCash(form({ who: h.caretaker.memberId, amount }))).rejects.toThrow("Bad amount");
    }
    await expect(giveCash(form({ who: h.caretaker.memberId }))).rejects.toThrow("Bad amount");
    expect(count("cash", "family_id = ?", h.familyId)).toBe(0);
    expect(householdBalance(h.familyId)).toMatchObject({ pending: 0, left: 0 });
  });

  it("accepts the largest amount allowed", async () => {
    const h = employerOnly();
    as(h.admin, h.familyId);
    await settle(giveCash(form({ who: h.admin.memberId, amount: "10000000" })));
    expect(householdBalance(h.familyId).left).toBe(10_000_000);
  });

  it("refuses a person who is not the other side of this household", async () => {
    const h = household();
    const otherAdmin = member(h.familyId, "admin", "second employer");
    as(h.admin, h.familyId);
    for (const who of ["", "nobody", otherAdmin.memberId]) {
      await expect(giveCash(form({ who, amount: "1000" }))).rejects.toThrow("Unknown member");
    }
    as(h.caretaker, h.familyId);
    for (const who of [h.caretaker.memberId, ""]) {
      await expect(giveCash(form({ who, amount: "1000" }))).rejects.toThrow("Unknown member");
    }
    expect(count("cash", "family_id = ?", h.familyId)).toBe(0);
  });

  it("refuses a caretaker who has left", async () => {
    const h = household();
    db.prepare("update member set active = 0 where id = ?").run(h.caretaker.memberId);
    as(h.admin, h.familyId);
    await expect(giveCash(form({ who: h.caretaker.memberId, amount: "1000" }))).rejects.toThrow("Unknown member");
    expect(count("cash", "family_id = ?", h.familyId)).toBe(0);
  });

  it("an employer of another household cannot give cash into this one", async () => {
    const a = household("A");
    const b = household("B");
    as(b.admin, a.familyId);
    await expect(giveCash(form({ who: a.caretaker.memberId, amount: "1000" }))).rejects.toThrow("Unknown member");
    await expect(giveCash(form({ who: a.admin.memberId, amount: "1000" }))).rejects.toThrow("Unknown member");
    expect(count("cash", "family_id = ?", a.familyId)).toBe(0);
    expect(householdBalance(a.familyId)).toMatchObject({ pending: 0, left: 0 });
  });

  it("someone signed out or in no household is sent away and nothing is stored", async () => {
    const h = household();
    fake.user = null;
    expect(await settle(giveCash(form({ who: h.caretaker.memberId, amount: "1000" })))).toBe("/sign-in");
    as({ userId: newId(), memberId: "" }, h.familyId);
    expect(await settle(giveCash(form({ who: h.caretaker.memberId, amount: "1000" })))).toBe("/start");
    expect(count("cash", "family_id = ?", h.familyId)).toBe(0);
  });

  it("lands in the household picked when the employer belongs to two", async () => {
    const a = employerOnly("A");
    const b = household("B");
    const inB = alsoIn(a.admin, b.familyId, "admin");

    as(a.admin, b.familyId);
    await settle(giveCash(form({ who: b.caretaker.memberId, amount: "700" })));
    await settle(giveCash(form({ who: inB.memberId, amount: "300" })));
    expect(cashIn(b.familyId).map((c) => [c.caretaker_id, c.given_by, c.amount])).toEqual([
      [b.caretaker.memberId, inB.memberId, 700],
      [inB.memberId, inB.memberId, 300],
    ]);
    expect(cashIn(a.familyId)).toHaveLength(0);

    as(a.admin, a.familyId);
    await settle(giveCash(form({ who: a.admin.memberId, amount: "50" })));
    await expect(giveCash(form({ who: b.caretaker.memberId, amount: "50" }))).rejects.toThrow("Unknown member");
    expect(householdBalance(a.familyId).left).toBe(50);
    expect(householdBalance(b.familyId)).toMatchObject({ pending: 700, left: 300 });
  });

  it("saving the same form twice adds the cash once", async () => {
    const h = employerOnly();
    as(h.admin, h.familyId);
    const cid = "6f1c2d3e-4a5b-4c6d-8e7f-901234567890";
    await settle(giveCash(form({ who: h.admin.memberId, amount: "800", cid })));
    await settle(giveCash(form({ who: h.admin.memberId, amount: "800", cid })));
    expect(householdBalance(h.familyId).left).toBe(800);
  });
});

describe("recording an expense from the form", () => {
  it("a caretaker's expense is hers, in her household, and the balance goes down by exactly the amount", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await settle(giveCash(form({ who: h.caretaker.memberId, amount: "5000" })));
    as(h.caretaker, h.familyId);
    await ackCash(cashIn(h.familyId)[0].id);

    expect(await settle(addExpense(form({ amount: "320", category: "food", note: "market" })))).toBe("/home?saved=1");
    expect(expensesIn(h.familyId)).toEqual([
      expect.objectContaining({ member_id: h.caretaker.memberId, created_by: h.caretaker.memberId, amount: 320, category: "food" }),
    ]);
    expect(householdBalance(h.familyId)).toMatchObject({ spent: 320, left: 4680 });
  });

  it("a caretaker cannot say someone else paid", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await settle(addExpense(form({ amount: "100", category: "food", payer: h.admin.memberId })));
    expect(expensesIn(h.familyId).map((e) => e.member_id)).toEqual([h.caretaker.memberId]);
  });

  it("an employer records it as paid by themselves or by a caretaker of the household", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await settle(addExpense(form({ amount: "200", category: "daily" })));
    await settle(addExpense(form({ amount: "300", category: "daily", payer: h.caretaker.memberId })));
    expect(expensesIn(h.familyId).map((e) => [e.member_id, e.created_by])).toEqual([
      [h.admin.memberId, h.admin.memberId],
      [h.caretaker.memberId, h.admin.memberId],
    ]);
    expect(householdBalance(h.familyId)).toMatchObject({ spent: 500, left: -500 });
  });

  it("an unknown category is kept as other", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await settle(addExpense(form({ amount: "50", category: "casino" })));
    expect(expensesIn(h.familyId)[0].category).toBe("other");
  });

  it("rounds a decimal amount to whole money", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await settle(addExpense(form({ amount: "49.5", category: "food" })));
    expect(householdBalance(h.familyId).spent).toBe(50);
  });

  it("refuses zero, negative, non-numeric and huge amounts and stores nothing", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    for (const amount of ["0", "0.4", "-50", "-0", "abc", "", "5e3", "1.2.3", "12abc", "Infinity", "NaN", "10000001", "99999999999999999999"]) {
      await expect(addExpense(form({ amount, category: "food" }))).rejects.toThrow("Bad amount");
    }
    await expect(addExpense(form({ category: "food" }))).rejects.toThrow("Bad amount");
    expect(count("expense", "family_id = ?", h.familyId)).toBe(0);
    expect(householdBalance(h.familyId).left).toBe(0);
  });

  it("a member of another household cannot write into this one", async () => {
    const a = household("A");
    const b = household("B");
    as(b.caretaker, a.familyId);
    await settle(addExpense(form({ amount: "100", category: "food" })));
    as(b.admin, a.familyId);
    await settle(addExpense(form({ amount: "200", category: "food", payer: a.caretaker.memberId })));
    await settle(addExpense(form({ amount: "300", category: "food", payer: a.admin.memberId })));
    expect(count("expense", "family_id = ?", a.familyId)).toBe(0);
    expect(householdBalance(a.familyId).spent).toBe(0);
    expect(expensesIn(b.familyId).map((e) => e.member_id)).toEqual([b.caretaker.memberId, b.admin.memberId, b.admin.memberId]);
  });

  it("someone signed out or in no household is sent away and nothing is stored", async () => {
    const h = household();
    fake.user = null;
    expect(await settle(addExpense(form({ amount: "100", category: "food" })))).toBe("/sign-in");
    as({ userId: newId(), memberId: "" }, h.familyId);
    expect(await settle(addExpense(form({ amount: "100", category: "food" })))).toBe("/start");
    expect(count("expense", "family_id = ?", h.familyId)).toBe(0);
  });

  it("lands in the household picked when the member belongs to two", async () => {
    const a = household("A");
    const b = household("B");
    const inB = alsoIn(a.caretaker, b.familyId, "caretaker");
    as(a.caretaker, b.familyId);
    await settle(addExpense(form({ amount: "150", category: "food" })));
    expect(expensesIn(b.familyId).map((e) => e.member_id)).toEqual([inB.memberId]);
    expect(householdBalance(a.familyId).spent).toBe(0);
    expect(householdBalance(b.familyId).spent).toBe(150);
  });

  it("saving the same form twice records the expense once", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const cid = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    await settle(addExpense(form({ amount: "80", category: "food", cid })));
    await settle(addExpense(form({ amount: "80", category: "food", cid })));
    expect(householdBalance(h.familyId).spent).toBe(80);
  });
});

describe("deleting a salary or health record", () => {
  it("an employer of the household deletes it, and the deletion is in the history", async () => {
    const h = household();
    const id = await salary(h);
    as(h.admin, h.familyId);
    expect(await settle(deleteRecord(id, "/more"))).toBe("/more");
    expect(recordsIn(h.familyId)).toEqual([]);
    const hist = historyOf(id, { id: h.admin.memberId, role: "admin", family_id: h.familyId });
    expect(hist.map((r) => r.action)).toEqual(["delete", "create"]);
    expect(JSON.parse(hist[0].before!)).toMatchObject({ kind: "salary", amount: 20000 });
  });

  it("a second employer of the household may delete it too", async () => {
    const h = household();
    const id = await salary(h);
    const other = member(h.familyId, "admin", "second employer");
    as(other, h.familyId);
    await settle(deleteRecord(id));
    expect(recordsIn(h.familyId)).toEqual([]);
  });

  it("a health record is deleted the same way", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await settle(addRecord(form({ kind: "health", amount: "800", date: "2026-12-01" })));
    const [id] = recordsIn(h.familyId);
    await settle(deleteRecord(id));
    expect(recordsIn(h.familyId)).toEqual([]);
  });

  it("a caretaker cannot delete one, even her own salary", async () => {
    const h = household();
    const id = await salary(h);
    as(h.caretaker, h.familyId);
    expect(await settle(deleteRecord(id, "/more"))).toBe("/home");
    expect(recordsIn(h.familyId)).toEqual([id]);
  });

  it("an employer of another household cannot delete one", async () => {
    const a = household("A");
    const b = household("B");
    const id = await salary(a);
    as(b.admin, a.familyId);
    await settle(deleteRecord(id));
    expect(recordsIn(a.familyId)).toEqual([id]);
    expect(count("audit", "entity_id = ? and action = 'delete'", id)).toBe(0);
  });

  it("an employer of two households cannot delete one household's record while the other is picked", async () => {
    const a = household("A");
    const b = household("B");
    alsoIn(a.admin, b.familyId, "admin");
    const id = await salary(a);
    as(a.admin, b.familyId);
    await settle(deleteRecord(id));
    expect(recordsIn(a.familyId)).toEqual([id]);
    as(a.admin, a.familyId);
    await settle(deleteRecord(id));
    expect(recordsIn(a.familyId)).toEqual([]);
  });

  it("someone signed out is sent to sign in and the record stays", async () => {
    const h = household();
    const id = await salary(h);
    fake.user = null;
    expect(await settle(deleteRecord(id))).toBe("/sign-in");
    expect(recordsIn(h.familyId)).toEqual([id]);
  });

  it("an unknown record changes nothing", async () => {
    const h = household();
    const id = await salary(h);
    as(h.admin, h.familyId);
    expect(await settle(deleteRecord("nope", "/more"))).toBe("/more");
    expect(recordsIn(h.familyId)).toEqual([id]);
  });
});
