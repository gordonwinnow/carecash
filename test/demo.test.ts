import { describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import { createInvite, startDemo } from "@/app/actions";
import { fake, settle } from "./fake";
import { as, count, household } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

/** A guest: an anonymous sign-in, as "Try the demo" makes one. */
const guest = () => {
  const user = { id: newId(), name: "", email: `${newId()}@guest.local`, isAnonymous: true };
  fake.user = user;
  fake.cookies.clear();
  return user;
};
const demoOf = async (role: "admin" | "caretaker") => {
  const user = guest();
  const to = await settle(startDemo(role));
  return { user, to, familyId: fake.cookies.get("fid")! };
};

type Member = { id: string; user_id: string; role: string; active: number };
const membersOf = (familyId: string) => db.prepare("select id, user_id, role, active from member where family_id = ? order by role").all(familyId) as Member[];
const familyRow = (familyId: string) => db.prepare("select * from family where id = ?").get(familyId) as { demo: number; name: string; carrier: string | null };
const snapshot = (familyId: string) =>
  Object.fromEntries(
    ["family", "member", "cash", "expense", "record", "invite", "audit"].map((t) => [
      t, db.prepare(`select * from ${t} where ${t === "family" ? "id" : "family_id"} = ? order by rowid`).all(familyId),
    ]),
  );

describe("startDemo", () => {
  it("makes a household marked as a demo, picks it, and goes home", async () => {
    const d = await demoOf("admin");
    expect(d.to).toBe("/home");
    expect(d.familyId).toBeTruthy();
    expect(familyRow(d.familyId).demo).toBe(1);
  });

  it("fills it with sample cash, spending and records", async () => {
    const d = await demoOf("admin");
    expect(count("cash", "family_id = ?", d.familyId)).toBeGreaterThan(0);
    expect(count("expense", "family_id = ?", d.familyId)).toBeGreaterThan(0);
    expect(count("record", "family_id = ?", d.familyId)).toBeGreaterThan(0);
    expect(count("cash", "family_id = ? and ack_at is null", d.familyId)).toBeGreaterThan(0);
  });

  it("its sample barcode is not a real, usable code", async () => {
    const d = await demoOf("admin");
    expect(familyRow(d.familyId).carrier).toBe("/SAMPLE");
  });

  it("the guest is the employer, and the caretaker is nobody's account", async () => {
    const d = await demoOf("admin");
    const [admin, caretaker] = membersOf(d.familyId);
    expect(admin).toMatchObject({ role: "admin", user_id: d.user.id, active: 1 });
    expect(caretaker.role).toBe("caretaker");
    expect(caretaker.user_id).toMatch(/^demo:/);
  });

  it("the guest can be the caretaker instead", async () => {
    const d = await demoOf("caretaker");
    const [admin, caretaker] = membersOf(d.familyId);
    expect(caretaker).toMatchObject({ role: "caretaker", user_id: d.user.id });
    expect(admin.user_id).toMatch(/^demo:/);
  });

  it("any other role gives the employer's view", async () => {
    const d = await demoOf("owner" as "admin");
    expect(membersOf(d.familyId).find((m) => m.user_id === d.user.id)?.role).toBe("admin");
  });

  it("all the sample data stays inside the demo household", async () => {
    const d = await demoOf("admin");
    const ids = membersOf(d.familyId).map((m) => m.id);
    const outside = (sql: string) => (db.prepare(sql).all(d.familyId) as { who: string | null }[]).map((r) => r.who).filter((w) => w !== null && !ids.includes(w));
    expect(outside("select caretaker_id as who from cash where family_id = ?")).toEqual([]);
    expect(outside("select member_id as who from expense where family_id = ?")).toEqual([]);
    expect(outside("select caretaker_id as who from record where family_id = ?")).toEqual([]);
  });

  it("needs a guest sign-in: a real account or nobody is sent to sign in, and nothing is made", async () => {
    const before = count("family", "demo = 1");
    as({ userId: newId(), memberId: "" });
    expect(await settle(startDemo("admin"))).toBe("/sign-in");
    fake.user = null;
    expect(await settle(startDemo("admin"))).toBe("/sign-in");
    expect(count("family", "demo = 1")).toBe(before);
    expect(fake.cookies.get("fid")).toBeUndefined();
  });

  it("each guest gets a household of their own", async () => {
    const a = await demoOf("admin");
    const b = await demoOf("admin");
    expect(a.familyId).not.toBe(b.familyId);
    expect(membersOf(b.familyId).some((m) => m.user_id === a.user.id)).toBe(false);
  });

  it("never changes a real household, old or new", async () => {
    const fresh = household("Fresh");
    const old = household("Old");
    const longAgo = Date.now() - 30 * 24 * 3600 * 1000;
    db.prepare("update family set created_at = ? where id = ?").run(longAgo, old.familyId);
    db.prepare("insert into expense (id, family_id, member_id, amount, category, spent_at, created_at) values (?, ?, ?, 120, 'food', ?, ?)")
      .run(newId(), old.familyId, old.caretaker.memberId, longAgo, longAgo);
    db.prepare("insert into cash (id, family_id, caretaker_id, amount, given_by, created_at, ack_at) values (?, ?, ?, 3000, ?, ?, ?)")
      .run(newId(), old.familyId, old.caretaker.memberId, old.admin.memberId, longAgo, longAgo);
    as(old.admin, old.familyId);
    await createInvite("caretaker");
    const before = [snapshot(fresh.familyId), snapshot(old.familyId)];
    await demoOf("admin");
    await demoOf("caretaker");
    expect([snapshot(fresh.familyId), snapshot(old.familyId)]).toEqual(before);
  });
});

describe("in a demo household", () => {
  it("the employer cannot create invites, and none are stored", async () => {
    const d = await demoOf("admin");
    await expect(createInvite("caretaker")).rejects.toThrow("No invites in the demo");
    await expect(createInvite("admin")).rejects.toThrow("No invites in the demo");
    expect(count("invite", "family_id = ?", d.familyId)).toBe(0);
  });

  it("the caretaker cannot create invites either", async () => {
    const d = await demoOf("caretaker");
    expect(await settle(createInvite("caretaker"))).toBe("/home");
    expect(count("invite", "family_id = ?", d.familyId)).toBe(0);
  });
});
