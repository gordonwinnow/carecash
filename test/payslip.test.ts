import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { savePayslip, setLabs } from "@/app/actions";
import { settle, timeAt } from "./fake";
import { as, count, form, household, type Seeded } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
});
afterEach(() => vi.useRealTimers());

/** A household with Labs switched on, signed in as the employer. */
async function labsHousehold(): Promise<Seeded> {
  const h = household();
  as(h.admin, h.familyId);
  await settle(setLabs(true));
  return h;
}

const slipFields = (h: Seeded, extra: Record<string, string> = {}) => ({
  member: h.caretaker.memberId, month: "2026-12", lang: "id", paidDate: "2026-12-05", ...extra,
});
const slips = (h: Seeded) => db.prepare("select data from payslip where family_id = ?").all(h.familyId) as { data: string }[];
const stored = (h: Seeded) => JSON.parse(slips(h)[0].data) as Record<string, unknown>;
const records = (h: Seeded) => count("record", "family_id = ?", h.familyId);

describe("savePayslip", () => {
  it("needs Labs to be on (otherwise it sends the employer to settings and stores nothing)", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await settle(savePayslip(form(slipFields(h, { base: "20000" }))))).toBe("/settings");
    expect(slips(h)).toHaveLength(0);
  });

  it.each([
    ["-500", "nhi"],
    ["-500", "otherDeduct"],
    ["-500", "base"],
    ["5e3", "overtime"],
    ["1000001", "base"],
    ["12abc", "otherPay"],
    ["1-2", "nhi"],
    ["NT$-5", "nhi"],
  ])("refuses %j in %s and stores nothing", async (value, field) => {
    const h = await labsHousehold();
    await expect(settle(savePayslip(form(slipFields(h, { base: "20000", [field]: value, record: "1" }))))).rejects.toThrow("Bad slip");
    expect(slips(h)).toHaveLength(0);
    expect(records(h)).toBe(0);
  });

  it("blank or missing fields save as 0", async () => {
    const h = await labsHousehold();
    const to = await settle(savePayslip(form(slipFields(h, { base: "", overtime: "  ", nhi: "" }))));
    expect(to).toContain("saved=1");
    expect(stored(h)).toMatchObject({ base: 0, overtime: 0, otherPay: 0, nhi: 0, otherDeduct: 0 });
  });

  it("accepts the usual decoration: NT$28,590 saves as 28590; decimals are rounded; 1,000,000 is the top", async () => {
    const h = await labsHousehold();
    await settle(savePayslip(form(slipFields(h, { base: "NT$28,590", overtime: "1,000.6 元", otherPay: " $ 1000000 ", nhi: "0" }))));
    expect(stored(h)).toMatchObject({ base: 28590, overtime: 1001, otherPay: 1_000_000, nhi: 0 });
  });

  it("with record ticked, creates the salary record for the right net", async () => {
    const h = await labsHousehold();
    await settle(savePayslip(form(slipFields(h, { base: "NT$28,590", overtime: "1,000", otherPay: "500", nhi: "443", otherDeduct: "1,000", record: "1" }))));
    const r = db.prepare("select kind, amount, caretaker_id, date from record where family_id = ?").all(h.familyId) as { kind: string; amount: number; caretaker_id: string; date: string }[];
    expect(r).toEqual([{ kind: "salary", amount: 28590 + 1000 + 500 - 443 - 1000, caretaker_id: h.caretaker.memberId, date: "2026-12-05" }]);
  });

  it("without record ticked, creates no salary record", async () => {
    const h = await labsHousehold();
    await settle(savePayslip(form(slipFields(h, { base: "20000" }))));
    expect(slips(h)).toHaveLength(1);
    expect(records(h)).toBe(0);
  });
});
