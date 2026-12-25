import { describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { saveCaretakerDates, setLabs, toggleChecklist } from "@/app/actions";
import { settle } from "./fake";
import { as, count, form, household, member, type Seeded } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

/** A household with Labs switched on, signed in as the employer. */
async function labsHousehold(name?: string): Promise<Seeded> {
  const h = household(name);
  as(h.admin, h.familyId);
  await settle(setLabs(true));
  return h;
}

type Dates = { arrival_date: string | null; contract_start: string | null; arc_expiry: string | null };
const datesOf = (memberId: string) =>
  db.prepare("select arrival_date, contract_start, arc_expiry from member where id = ?").get(memberId) as Dates;
const NONE = { arrival_date: null, contract_start: null, arc_expiry: null };
const DATES = { arrival_date: "2026-03-01", contract_start: "2026-03-02", arc_expiry: "2029-03-01" };
const ticked = (memberId: string) => count("checklist_done", "member_id = ?", memberId);

describe("saveCaretakerDates", () => {
  it("an employer saves a caretaker's key dates", async () => {
    const h = await labsHousehold();
    expect(await settle(saveCaretakerDates(h.caretaker.memberId, form(DATES)))).toBe(`/labs/checklist?m=${h.caretaker.memberId}`);
    expect(datesOf(h.caretaker.memberId)).toEqual(DATES);
  });

  it("a date that is blank or not a date is saved as none", async () => {
    const h = await labsHousehold();
    await settle(saveCaretakerDates(h.caretaker.memberId, form(DATES)));
    await settle(saveCaretakerDates(h.caretaker.memberId, form({ arrival_date: "", contract_start: "next week", arc_expiry: "2029-13-01" })));
    expect(datesOf(h.caretaker.memberId)).toEqual(NONE);
  });

  it("needs Labs to be on", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await settle(saveCaretakerDates(h.caretaker.memberId, form(DATES)))).toBe("/settings");
    expect(datesOf(h.caretaker.memberId)).toEqual(NONE);
  });

  it("a caretaker cannot set dates, not even her own", async () => {
    const h = await labsHousehold();
    as(h.caretaker, h.familyId);
    expect(await settle(saveCaretakerDates(h.caretaker.memberId, form(DATES)))).toBe("/home");
    expect(datesOf(h.caretaker.memberId)).toEqual(NONE);
  });

  it("only for a caretaker of the employer's own household", async () => {
    const a = await labsHousehold("A");
    const b = await labsHousehold("B");
    as(a.admin, a.familyId);
    expect(await settle(saveCaretakerDates(b.caretaker.memberId, form(DATES)))).toBe("/labs/checklist");
    expect(datesOf(b.caretaker.memberId)).toEqual(NONE);
    as(a.admin, b.familyId);
    await settle(saveCaretakerDates(b.caretaker.memberId, form(DATES)));
    expect(datesOf(b.caretaker.memberId)).toEqual(NONE);
  });

  it("not for an employer, or a caretaker who was removed", async () => {
    const h = await labsHousehold();
    const other = member(h.familyId, "admin");
    db.prepare("update member set active = 0 where id = ?").run(h.caretaker.memberId);
    await settle(saveCaretakerDates(other.memberId, form(DATES)));
    await settle(saveCaretakerDates(h.caretaker.memberId, form(DATES)));
    expect(datesOf(other.memberId)).toEqual(NONE);
    expect(datesOf(h.caretaker.memberId)).toEqual(NONE);
  });
});

describe("toggleChecklist", () => {
  it("ticks an item for a month, and a second tap unticks it", async () => {
    const h = await labsHousehold();
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-12"));
    const row = db.prepare("select family_id, item_key, period, done_by from checklist_done where member_id = ?").get(h.caretaker.memberId);
    expect(row).toEqual({ family_id: h.familyId, item_key: "salary", period: "2026-12", done_by: h.admin.memberId });
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-12"));
    expect(ticked(h.caretaker.memberId)).toBe(0);
  });

  it("each item and period is ticked on its own", async () => {
    const h = await labsHousehold();
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-12"));
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-11"));
    await settle(toggleChecklist(h.caretaker.memberId, "nhi", "2026-12"));
    expect(ticked(h.caretaker.memberId)).toBe(3);
  });

  it("refuses an unknown item or a malformed period", async () => {
    const h = await labsHousehold();
    await settle(toggleChecklist(h.caretaker.memberId, "holiday", "2026-12"));
    await settle(toggleChecklist(h.caretaker.memberId, "toString", "2026-12"));
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "12"));
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026/12/01"));
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-12-01-extra"));
    expect(ticked(h.caretaker.memberId)).toBe(0);
  });

  it("needs Labs to be on", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-12"))).toBe("/settings");
    expect(ticked(h.caretaker.memberId)).toBe(0);
  });

  it("a caretaker cannot tick items", async () => {
    const h = await labsHousehold();
    as(h.caretaker, h.familyId);
    expect(await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-12"))).toBe("/home");
    expect(ticked(h.caretaker.memberId)).toBe(0);
  });

  it("only for a caretaker of the employer's own household", async () => {
    const a = await labsHousehold("A");
    const b = await labsHousehold("B");
    as(b.admin, b.familyId);
    await settle(toggleChecklist(b.caretaker.memberId, "salary", "2026-12"));
    as(a.admin, a.familyId);
    await settle(toggleChecklist(b.caretaker.memberId, "salary", "2026-12"));
    await settle(toggleChecklist(b.caretaker.memberId, "nhi", "2026-12"));
    as(a.admin, b.familyId);
    await settle(toggleChecklist(b.caretaker.memberId, "salary", "2026-12"));
    const rows = db.prepare("select family_id, item_key from checklist_done where member_id = ?").all(b.caretaker.memberId);
    expect(rows).toEqual([{ family_id: b.familyId, item_key: "salary" }]);
  });

  it("not for an employer, or a caretaker who was removed", async () => {
    const h = await labsHousehold();
    const other = member(h.familyId, "admin");
    db.prepare("update member set active = 0 where id = ?").run(h.caretaker.memberId);
    await settle(toggleChecklist(other.memberId, "salary", "2026-12"));
    await settle(toggleChecklist(h.caretaker.memberId, "salary", "2026-12"));
    expect(count("checklist_done", "family_id = ?", h.familyId)).toBe(0);
  });
});
