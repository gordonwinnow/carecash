import { describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { removeCarrier, saveCarrier } from "@/app/actions";
import { settle } from "./fake";
import { as, count, form, household } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

const carrierOf = (familyId: string) => (db.prepare("select carrier from family where id = ?").get(familyId) as { carrier: string | null }).carrier;
const history = (familyId: string) =>
  db.prepare("select action, before, after from audit where family_id = ? and entity = 'carrier' order by at, rowid").all(familyId) as {
    action: string; before: string | null; after: string | null;
  }[];
const save = (code: string) => settle(saveCarrier(form({ code })));

describe("saveCarrier", () => {
  it("an employer saves the household's code and goes back to the barcode page", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await save("/ABC1234")).toBe("/carrier");
    expect(carrierOf(h.familyId)).toBe("/ABC1234");
  });

  it.each([
    ["abc1234", "/ABC1234"],
    [" /ab c12 34 ", "/ABC1234"],
    ["/a+b-c.1", "/A+B-C.1"],
  ])("tidies %j into %j", async (typed, stored) => {
    const h = household();
    as(h.admin, h.familyId);
    await save(typed);
    expect(carrierOf(h.familyId)).toBe(stored);
  });

  it.each(["/ABC123", "/ABC12345", "ABC_123", "/ABC12#4", "//ABC123", "/ABC1234\n/XYZ"])("refuses %j and keeps the old code", async (typed) => {
    const h = household();
    as(h.admin, h.familyId);
    await save("/GOOD123");
    await expect(saveCarrier(form({ code: typed }))).rejects.toThrow("Bad code");
    expect(carrierOf(h.familyId)).toBe("/GOOD123");
  });

  it("an empty code with no picture changes nothing", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await save("/GOOD123");
    expect(await save("   ")).toBe("/carrier");
    expect(carrierOf(h.familyId)).toBe("/GOOD123");
    expect(history(h.familyId)).toHaveLength(1);
  });

  it("a caretaker cannot set or change it", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    expect(await save("/ABC1234")).toBe("/home");
    expect(carrierOf(h.familyId)).toBeNull();
    as(h.admin, h.familyId);
    await save("/GOOD123");
    as(h.caretaker, h.familyId);
    expect(await save("/ABC1234")).toBe("/home");
    expect(carrierOf(h.familyId)).toBe("/GOOD123");
  });

  it("lands in the employer's own household, not one named in the cookie", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, b.familyId);
    await save("/ABC1234");
    expect(carrierOf(a.familyId)).toBe("/ABC1234");
    expect(carrierOf(b.familyId)).toBeNull();
  });

  it("an employer of two households sets it only in the one picked", async () => {
    const a = household("A");
    const b = household("B");
    db.prepare("update member set user_id = ? where id = ?").run(a.admin.userId, b.admin.memberId);
    as(a.admin, b.familyId);
    await save("/BBB1234");
    expect(carrierOf(b.familyId)).toBe("/BBB1234");
    expect(carrierOf(a.familyId)).toBeNull();
  });

  it("is written to the history: created, then updated with the old code", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await save("/FIRST12");
    await save("/SECOND1");
    const [created, updated] = history(h.familyId);
    expect(created).toMatchObject({ action: "create", before: null });
    expect(JSON.parse(created.after!)).toMatchObject({ code: "/FIRST12" });
    expect(updated.action).toBe("update");
    expect(JSON.parse(updated.before!)).toMatchObject({ code: "/FIRST12" });
    expect(JSON.parse(updated.after!)).toMatchObject({ code: "/SECOND1" });
  });
});

describe("removeCarrier", () => {
  it("an employer removes it, and that is written to the history", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await save("/ABC1234");
    expect(await settle(removeCarrier())).toBe("/carrier");
    expect(carrierOf(h.familyId)).toBeNull();
    expect(history(h.familyId).map((r) => r.action)).toEqual(["create", "delete"]);
  });

  it("with nothing saved, it changes nothing and writes no history", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await settle(removeCarrier())).toBe("/carrier");
    expect(history(h.familyId)).toHaveLength(0);
  });

  it("a caretaker cannot remove it", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await save("/ABC1234");
    as(h.caretaker, h.familyId);
    expect(await settle(removeCarrier())).toBe("/home");
    expect(carrierOf(h.familyId)).toBe("/ABC1234");
  });

  it("removes only the employer's own household's code", async () => {
    const a = household("A");
    const b = household("B");
    as(b.admin, b.familyId);
    await save("/BBB1234");
    as(a.admin, a.familyId);
    await save("/AAA1234");
    as(a.admin, b.familyId);
    await settle(removeCarrier());
    expect(carrierOf(a.familyId)).toBeNull();
    expect(carrierOf(b.familyId)).toBe("/BBB1234");
    expect(count("audit", "family_id = ? and entity = 'carrier'", b.familyId)).toBe(1);
  });
});
