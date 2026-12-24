import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { householdBalance } from "@/lib/ctx";
import { historyOf } from "@/lib/audit";
import { ackCash, ackRecord, addRecord, giveCashInstant, setAckMode, toggleShare, updateRecord } from "@/app/actions";
import { settle, timeAt } from "./fake";
import { as, form, household, member, type Seeded } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

type Rec = { id: string; kind: string; amount: number; caretaker_id: string | null; shared: number; method: string | null; ack_at: number | null; ack_sig: string | null; date: string };
const records = (familyId: string) => db.prepare("select * from record where family_id = ? order by created_at").all(familyId) as Rec[];
const SIG = "data:image/png;base64,iVBORw0KGgo=";

/** The employer records a salary for the household's caretaker and returns the row. */
async function paySalary(h: Seeded, fields: Record<string, string> = {}) {
  as(h.admin, h.familyId);
  expect(await settle(addRecord(form({ kind: "salary", caretaker: h.caretaker.memberId, amount: "20000", date: "2026-12-05", ...fields })))).toBe("/more");
  return records(h.familyId).at(-1)!;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
});
afterEach(() => vi.useRealTimers());

describe("salary records", () => {
  it("a salary for a caretaker is shown to her and waits for her confirmation; paid in cash unless transfer is chosen", async () => {
    const h = household();
    const cash = await paySalary(h);
    expect(cash).toMatchObject({ kind: "salary", amount: 20000, caretaker_id: h.caretaker.memberId, shared: 1, method: "cash", ack_at: null, date: "2026-12-05" });
    const transfer = await paySalary(h, { method: "transfer" });
    expect(transfer.method).toBe("transfer");
    const odd = await paySalary(h, { method: "bitcoin" });
    expect(odd.method).toBe("cash");
  });

  it("health and other records have no payment method and stay private unless shared", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await settle(addRecord(form({ kind: "health", amount: "800", date: "2026-12-01", method: "transfer" })));
    expect(records(h.familyId)[0]).toMatchObject({ kind: "health", method: null, shared: 0, caretaker_id: null });
  });

  it("a salary does not change the household cash balance", async () => {
    const h = household();
    await paySalary(h);
    expect(householdBalance(h.familyId).left).toBe(0);
  });

  it("only employers can record salary", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    expect(await settle(addRecord(form({ kind: "salary", caretaker: h.caretaker.memberId, amount: "99999" })))).toBe("/home");
    expect(records(h.familyId)).toHaveLength(0);
  });

  it("a caretaker of another household cannot be named on a salary", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, a.familyId);
    await settle(addRecord(form({ kind: "salary", caretaker: b.caretaker.memberId, amount: "20000", date: "2026-12-05" })));
    expect(records(a.familyId)[0].caretaker_id).toBeNull();
  });

  it("a record without a date is dated today in Taiwan time", async () => {
    const h = household();
    timeAt("2026-12-10T07:00:00+08:00");
    as(h.admin, h.familyId);
    await settle(addRecord(form({ kind: "health", amount: "800" })));
    expect(records(h.familyId)[0].date).toBe("2026-12-10");
  });

  it("a record sent at 23:30 Taiwan time without a date gets that Taiwan date", async () => {
    const h = household();
    timeAt("2026-12-10T23:30:00+08:00");
    as(h.admin, h.familyId);
    await settle(addRecord(form({ kind: "health", amount: "800" })));
    expect(records(h.familyId)[0].date).toBe("2026-12-10");
  });

  it("a caretaker's salary cannot be hidden from her", async () => {
    const h = household();
    const r = await paySalary(h);
    await toggleShare(r.id);
    expect(records(h.familyId)[0].shared).toBe(1);
  });
});

describe("confirming receipt (tap)", () => {
  it("the caretaker confirms with one tap; the confirmation is in the history", async () => {
    const h = household();
    const r = await paySalary(h);
    as(h.caretaker, h.familyId);
    await ackRecord(r.id);
    expect(records(h.familyId)[0]).toMatchObject({ ack_at: Date.now(), ack_sig: null });
    const hist = historyOf(r.id, { id: h.admin.memberId, role: "admin", family_id: h.familyId });
    expect(hist.map((x) => x.action)).toEqual(["ack", "create"]);
  });

  it("confirming twice keeps the first time", async () => {
    const h = household();
    const r = await paySalary(h);
    as(h.caretaker, h.familyId);
    await ackRecord(r.id);
    const first = records(h.familyId)[0].ack_at;
    timeAt("2026-12-11T12:00:00+08:00");
    await ackRecord(r.id);
    expect(records(h.familyId)[0].ack_at).toBe(first);
  });

  it("nobody else can confirm her salary: not the employer, not a second caretaker, not another household", async () => {
    const h = household();
    const r = await paySalary(h);
    const second = member(h.familyId, "caretaker", "second");
    const other = household("B");
    for (const [who, fid] of [[h.admin, h.familyId], [second, h.familyId], [other.caretaker, other.familyId]] as const) {
      as(who, fid);
      await ackRecord(r.id);
    }
    expect(records(h.familyId)[0].ack_at).toBeNull();
  });
});

describe("confirming receipt (signature mode)", () => {
  async function signatureHousehold() {
    const h = household();
    as(h.admin, h.familyId);
    await setAckMode("signature");
    return h;
  }

  it("a salary confirmation without a signature is refused", async () => {
    const h = await signatureHousehold();
    const r = await paySalary(h, { method: "transfer" });
    as(h.caretaker, h.familyId);
    await expect(ackRecord(r.id)).rejects.toThrow("Signature required");
    await expect(ackRecord(r.id, "data:image/jpeg;base64,xxxx")).rejects.toThrow("Signature required");
    await expect(ackRecord(r.id, `data:image/png;base64,${"A".repeat(300_000)}`)).rejects.toThrow("Signature required");
    expect(records(h.familyId)[0].ack_at).toBeNull();
  });

  it("with a signature it is confirmed and the signature kept", async () => {
    const h = await signatureHousehold();
    const r = await paySalary(h);
    as(h.caretaker, h.familyId);
    await ackRecord(r.id, SIG);
    expect(records(h.familyId)[0]).toMatchObject({ ack_at: Date.now(), ack_sig: SIG });
  });

  it("household cash needs a signature too", async () => {
    const h = await signatureHousehold();
    await giveCashInstant(form({ who: h.caretaker.memberId, amount: "5000" }));
    const { id } = db.prepare("select id from cash where family_id = ?").get(h.familyId) as { id: string };
    as(h.caretaker, h.familyId);
    await expect(ackCash(id)).rejects.toThrow("Signature required");
    expect(householdBalance(h.familyId).left).toBe(0);
    await ackCash(id, SIG);
    expect(householdBalance(h.familyId).left).toBe(5000);
  });

  it("only employers can switch the mode", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    expect(await settle(setAckMode("signature"))).toBe("/home");
    expect(db.prepare("select ack_mode from family where id = ?").get(h.familyId)).toEqual({ ack_mode: "tap" });
  });
});

describe("editing a confirmed salary", () => {
  async function confirmed() {
    const h = household();
    as(h.admin, h.familyId);
    await setAckMode("signature");
    const r = await paySalary(h);
    as(h.caretaker, h.familyId);
    await ackRecord(r.id, SIG);
    as(h.admin, h.familyId);
    return { h, r };
  }
  const edit = (h: Seeded, id: string, fields: Record<string, string>) =>
    settle(updateRecord(id, form({ kind: "salary", caretaker: h.caretaker.memberId, amount: "20000", date: "2026-12-05", ...fields })));

  it("a change to the note or method keeps her confirmation and signature", async () => {
    const { h, r } = await confirmed();
    await edit(h, r.id, { note: "December", method: "transfer" });
    expect(records(h.familyId)[0]).toMatchObject({ note: "December", method: "transfer", ack_sig: SIG });
    expect(records(h.familyId)[0].ack_at).not.toBeNull();
  });

  it("a changed amount must be confirmed again, and the old signature is cleared", async () => {
    const { h, r } = await confirmed();
    await edit(h, r.id, { amount: "18000" });
    expect(records(h.familyId)[0]).toMatchObject({ amount: 18000, ack_at: null, ack_sig: null });
  });

  it("a changed person must confirm it", async () => {
    const { h, r } = await confirmed();
    const second = member(h.familyId, "caretaker", "second");
    await edit(h, r.id, { caretaker: second.memberId });
    expect(records(h.familyId)[0]).toMatchObject({ caretaker_id: second.memberId, ack_at: null, ack_sig: null });
  });

  it("an employer of another household cannot edit it", async () => {
    const { h, r } = await confirmed();
    const b = household("B");
    as(b.admin, b.familyId);
    expect(await settle(updateRecord(r.id, form({ kind: "salary", amount: "1" })))).toBe("/more");
    expect(records(h.familyId)[0]).toMatchObject({ amount: 20000, ack_sig: SIG });
  });
});
