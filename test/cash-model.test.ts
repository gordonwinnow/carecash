import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chooseCashModel, createFamily } from "@/app/actions";
import { cashModelOf, paidFirst } from "@/lib/cash-model";
import { householdBalance } from "@/lib/ctx";
import { db, newId } from "@/lib/db";
import { fake, settle } from "./fake";
import { as, form, household, member, type Person } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

const stored = (fid: string) => (db.prepare("select cash_model from family where id = ?").get(fid) as { cash_model: string | null }).cash_model;
async function newFamily() {
  const userId = newId();
  as({ userId, memberId: "" });
  const to = await settle(createFamily(form({ name: "New" })));
  return { to, fid: fake.cookies.get("fid")! };
}
const cash = (p: Person, fid: string, by: Person, amount: number, acked = true) =>
  db.prepare("insert into cash (id, family_id, caretaker_id, amount, given_by, created_by, created_at, ack_at) values (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(newId(), fid, p.memberId, amount, by.memberId, by.memberId, Date.now(), acked ? Date.now() : null);
const spend = (p: Person, fid: string, amount: number) =>
  db.prepare("insert into expense (id, family_id, member_id, amount, spent_at, created_at) values (?, ?, ?, ?, ?, ?)").run(newId(), fid, p.memberId, amount, Date.now(), Date.now());

afterEach(() => vi.unstubAllEnvs());

describe("the first-run question, switched off (the default)", () => {
  it("sends a new employer straight home, and asks nothing", async () => {
    const { to, fid } = await newFamily();
    expect(to).toBe("/home");
    expect(stored(fid)).toBeNull();
    expect(cashModelOf(fid)).toBeNull();
  });

  it("only the value 1 turns it on", async () => {
    for (const v of ["", "0", "true", "on"]) {
      vi.stubEnv("CASH_QUESTION", v);
      expect((await newFamily()).to).toBe("/home");
    }
  });

  it("ignores an answer given while it was on, so switching off brings back today's screens", async () => {
    vi.stubEnv("CASH_QUESTION", "1");
    const { fid } = await newFamily();
    await settle(chooseCashModel(form({ model: "self", first: "1" })));
    expect(cashModelOf(fid)).toBe("self");
    vi.stubEnv("CASH_QUESTION", "");
    expect(cashModelOf(fid)).toBeNull();
  });
});

describe("the first-run question, switched on", () => {
  beforeEach(() => vi.stubEnv("CASH_QUESTION", "1"));

  it("asks a new employer, then goes home with the answer kept", async () => {
    const { to, fid } = await newFamily();
    expect(to).toBe("/start/cash");
    expect(cashModelOf(fid)).toBe("unsure");
    expect(await settle(chooseCashModel(form({ model: "errand", first: "1" })))).toBe("/home");
    expect(cashModelOf(fid)).toBe("errand");
  });

  it("can be changed later in Settings, staying on the page", async () => {
    const { fid } = await newFamily();
    expect(await settle(chooseCashModel(form({ model: "self" })))).toBeNull();
    expect(await settle(chooseCashModel(form({ model: "lump" })))).toBeNull();
    expect(cashModelOf(fid)).toBe("lump");
  });

  it("leaves families made before it alone, even if an answer is posted", async () => {
    const h = household();
    expect(cashModelOf(h.familyId)).toBeNull();
    as(h.admin, h.familyId);
    await settle(chooseCashModel(form({ model: "self" })));
    expect(stored(h.familyId)).toBeNull();
  });

  it("does not let a caregiver change it, and ignores unknown answers", async () => {
    const { fid } = await newFamily();
    await settle(chooseCashModel(form({ model: "nonsense" })));
    expect(cashModelOf(fid)).toBe("unsure");
    as(member(fid, "caretaker"), fid);
    await settle(chooseCashModel(form({ model: "self" })));
    expect(cashModelOf(fid)).toBe("unsure");
  });

  it("changes no balance", async () => {
    const { fid } = await newFamily();
    const c = member(fid, "caretaker");
    spend(c, fid, 120);
    const before = householdBalance(fid);
    db.prepare("update family set cash_model = 'self' where id = ?").run(fid);
    expect(householdBalance(fid).left).toBe(before.left);
  });
});

describe("what the caregiver paid first", () => {
  it("is her spending minus the cash she confirmed, without the employer's own purchases", () => {
    const h = household();
    spend(h.admin, h.familyId, 5000);
    expect(paidFirst(h.familyId)).toBe(0);
    spend(h.caretaker, h.familyId, 300);
    expect(paidFirst(h.familyId)).toBe(300);
    cash(h.caretaker, h.familyId, h.admin, 200, false);
    expect(paidFirst(h.familyId)).toBe(300);
    cash(h.caretaker, h.familyId, h.admin, 200);
    expect(paidFirst(h.familyId)).toBe(100);
    cash(h.caretaker, h.familyId, h.admin, 1000);
    expect(paidFirst(h.familyId)).toBe(0);
  });

  it("is worked out per caregiver, so one's leftover cash does not hide what another paid", () => {
    const h = household();
    const second = member(h.familyId, "caretaker");
    cash(h.caretaker, h.familyId, h.admin, 1000);
    spend(second, h.familyId, 300);
    expect(paidFirst(h.familyId)).toBe(300);
  });

  it("never mixes in another household", () => {
    const a = household();
    const b = household();
    spend(b.caretaker, b.familyId, 700);
    expect(paidFirst(a.familyId)).toBe(0);
  });
});
