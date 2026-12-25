import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import {
  changeRole, createInvite, deleteEmptyFamily, joinFamily, removeMember, renameMe, switchFamily,
} from "@/app/actions";
import { fake, settle, timeAt } from "./fake";
import { as, count, form, household, member, type Person } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt("2026-12-10T12:00:00+08:00");
});
afterEach(() => vi.useRealTimers());

type Row = { id: string; role: string; active: number; name: string; family_id: string };
const row = (memberId: string) => db.prepare("select * from member where id = ?").get(memberId) as Row;
const invites = (familyId: string) => count("invite", "family_id = ?", familyId);
const rowsOf = (familyId: string, userId: string) => count("member", "family_id = ? and user_id = ?", familyId, userId);
/** A person with no household yet (a fresh sign-in). */
const newcomer = (): Person => ({ userId: newId(), memberId: "" });
const codeOf = async (p: Person, familyId: string, role: "admin" | "caretaker") => {
  as(p, familyId);
  return createInvite(role);
};

describe("invites: who can make them, what they grant", () => {
  it("an employer's invite stores the family, the role and a 7-day expiry", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    const inv = db.prepare("select * from invite where code = ?").get(code) as { family_id: string; role: string; created_by: string; expires_at: number };
    expect(inv).toMatchObject({ family_id: h.familyId, role: "caretaker", created_by: h.admin.memberId });
    expect(inv.expires_at - Date.now()).toBe(7 * 24 * 3600 * 1000);
  });

  it("a caretaker cannot create an invite, and nothing is stored", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    expect(await settle(createInvite("admin"))).toBe("/home");
    expect(await settle(createInvite("caretaker"))).toBe("/home");
    expect(invites(h.familyId)).toBe(0);
  });

  it("refuses an unknown role", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await expect(createInvite("owner" as "admin")).rejects.toThrow("Bad role");
    expect(invites(h.familyId)).toBe(0);
  });
});

describe("joining with an invite code", () => {
  it("joins the inviting family with the invited role and uses up the code", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    const p = newcomer();
    as(p);
    expect(await settle(joinFamily(code, form({ name: "Mei" })))).toBe("/home");
    const m = db.prepare("select * from member where family_id = ? and user_id = ?").get(h.familyId, p.userId) as Row;
    expect(m).toMatchObject({ role: "caretaker", active: 1, name: "Mei" });
    expect(fake.cookies.get("fid")).toBe(h.familyId);
    expect(invites(h.familyId)).toBe(0);
  });

  it("an admin invite makes an employer", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "admin");
    const p = newcomer();
    as(p);
    await settle(joinFamily(code, form({ name: "Partner" })));
    expect(db.prepare("select role from member where user_id = ?").get(p.userId)).toEqual({ role: "admin" });
  });

  it("an unknown code is refused and nobody is added", async () => {
    const h = household();
    const p = newcomer();
    as(p);
    expect(await settle(joinFamily("nope", form({ name: "X" })))).toBe("/join/nope");
    expect(count("member", "user_id = ?", p.userId)).toBe(0);
    expect(count("member", "family_id = ?", h.familyId)).toBe(2);
  });

  it("a used code cannot be used again", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    const a = newcomer();
    as(a);
    await settle(joinFamily(code, form({ name: "A" })));
    const b = newcomer();
    as(b);
    expect(await settle(joinFamily(code, form({ name: "B" })))).toBe(`/join/${code}`);
    expect(count("member", "user_id = ?", b.userId)).toBe(0);
  });

  it("an expired code is refused", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    timeAt("2026-12-18T12:00:01+08:00");
    const p = newcomer();
    as(p);
    expect(await settle(joinFamily(code, form({ name: "Late" })))).toBe(`/join/${code}`);
    expect(count("member", "user_id = ?", p.userId)).toBe(0);
  });

  it("a code still works on its last day", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    timeAt("2026-12-17T11:00:00+08:00");
    const p = newcomer();
    as(p);
    await settle(joinFamily(code, form({ name: "OK" })));
    expect(rowsOf(h.familyId, p.userId)).toBe(1);
  });

  it("joining twice with two codes does not duplicate the membership", async () => {
    const h = household();
    const c1 = await codeOf(h.admin, h.familyId, "caretaker");
    const c2 = await codeOf(h.admin, h.familyId, "caretaker");
    const p = newcomer();
    as(p);
    await settle(joinFamily(c1, form({ name: "Mei" })));
    await settle(joinFamily(c2, form({ name: "Mei" })));
    expect(rowsOf(h.familyId, p.userId)).toBe(1);
    expect(row(h.caretaker.memberId).active).toBe(1);
  });

  it("someone who was removed can rejoin with a new code, on the same row", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await removeMember(h.caretaker.memberId);
    expect(row(h.caretaker.memberId).active).toBe(0);
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    as(h.caretaker);
    await settle(joinFamily(code, form({ name: "Back" })));
    expect(row(h.caretaker.memberId)).toMatchObject({ active: 1, role: "caretaker", name: "Back" });
    expect(rowsOf(h.familyId, h.caretaker.userId)).toBe(1);
  });

  it("closes an empty household she made by mistake before joining", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    const p = newcomer();
    const oops = household("Oops");
    const mistake = oops.admin;
    db.prepare("delete from member where id = ?").run(oops.caretaker.memberId);
    db.prepare("update member set user_id = ? where id = ?").run(p.userId, mistake.memberId);
    as(p);
    await settle(joinFamily(code, form({ name: "Mei" })));
    expect(row(mistake.memberId).active).toBe(0);
    expect(rowsOf(h.familyId, p.userId)).toBe(1);
  });

  it("a family's only employer using a caretaker invite is not demoted, and the invite stays usable", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    as(h.admin);
    await settle(joinFamily(code, form({ name: "Boss" })));
    expect(row(h.admin.memberId).role).toBe("admin");
    const p = newcomer();
    as(p);
    await settle(joinFamily(code, form({ name: "Mei" })));
    expect(rowsOf(h.familyId, p.userId)).toBe(1);
  });

  it("an active caretaker opening an employer invite keeps the caretaker role", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "admin");
    as(h.caretaker);
    await settle(joinFamily(code, form({ name: "Mei" })));
    expect(row(h.caretaker.memberId).role).toBe("caretaker");
  });
});

describe("only an employer can change roles or remove members", () => {
  it("an employer can change a caretaker to employer and back", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await changeRole(h.caretaker.memberId, "admin");
    expect(row(h.caretaker.memberId).role).toBe("admin");
    await changeRole(h.caretaker.memberId, "caretaker");
    expect(row(h.caretaker.memberId).role).toBe("caretaker");
  });

  it("a caretaker cannot change roles (not even her own) or remove anyone", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    expect(await settle(changeRole(h.caretaker.memberId, "admin"))).toBe("/home");
    expect(await settle(changeRole(h.admin.memberId, "caretaker"))).toBe("/home");
    expect(await settle(removeMember(h.admin.memberId))).toBe("/home");
    expect(row(h.caretaker.memberId).role).toBe("caretaker");
    expect(row(h.admin.memberId)).toMatchObject({ role: "admin", active: 1 });
  });

  it("an employer removes a member: the row is kept but inactive, and she loses the household", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await removeMember(h.caretaker.memberId);
    expect(row(h.caretaker.memberId).active).toBe(0);
    as(h.caretaker, h.familyId);
    expect(await settle(createInvite("caretaker"))).toBe("/start");
  });

  it("an employer cannot remove or re-role themself", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await removeMember(h.admin.memberId);
    await changeRole(h.admin.memberId, "caretaker");
    expect(row(h.admin.memberId)).toMatchObject({ role: "admin", active: 1 });
  });

  it("with two employers, one cannot take the family down to zero employers", async () => {
    const h = household();
    const b = member(h.familyId, "admin");
    as(h.admin, h.familyId);
    await changeRole(b.memberId, "caretaker");
    // The remaining employer is now alone and cannot demote or remove themself
    await changeRole(h.admin.memberId, "caretaker");
    await removeMember(h.admin.memberId);
    expect(count("member", "family_id = ? and role = 'admin' and active = 1", h.familyId)).toBe(1);
  });

  it("refuses a made-up role", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await changeRole(h.caretaker.memberId, "owner" as "admin");
    expect(row(h.caretaker.memberId).role).toBe("caretaker");
  });

  it("changing a role is written to the history", async () => {
    const h = household();
    as(h.admin, h.familyId);
    const before = count("audit", "family_id = ?", h.familyId);
    await changeRole(h.caretaker.memberId, "admin");
    await removeMember(h.caretaker.memberId);
    expect(count("audit", "family_id = ?", h.familyId)).toBe(before + 2);
  });
});

describe("removing a member expires the invites they created", () => {
  /** Can a brand-new user still join with this code? Redirect back to the join page means no. */
  const canJoin = async (code: string, familyId: string) => {
    const p = newcomer();
    as(p);
    const to = await settle(joinFamily(code, form({ name: "New" })));
    if (to === `/join/${code}`) expect(count("member", "user_id = ?", p.userId)).toBe(0);
    return rowsOf(familyId, p.userId) === 1;
  };

  it("an unused invite from a removed employer no longer lets anyone join", async () => {
    const h = household();
    const boss2 = member(h.familyId, "admin");
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    const before = count("member", "family_id = ?", h.familyId);
    as(boss2, h.familyId);
    await removeMember(h.admin.memberId);
    expect(row(h.admin.memberId).active).toBe(0);
    expect(await canJoin(code, h.familyId)).toBe(false);
    expect(count("member", "family_id = ?", h.familyId)).toBe(before);
  });

  it("an employer moved to caretaker loses the unused invites they made; others' still work", async () => {
    const h = household();
    const boss2 = member(h.familyId, "admin");
    const theirs = await codeOf(h.admin, h.familyId, "admin");
    const kept = await codeOf(boss2, h.familyId, "caretaker");
    as(boss2, h.familyId);
    await changeRole(h.admin.memberId, "caretaker");
    expect(row(h.admin.memberId).role).toBe("caretaker");
    expect(await canJoin(theirs, h.familyId)).toBe(false);
    expect(await canJoin(kept, h.familyId)).toBe(true);
  });

  it("a household closed as empty takes no one in with its old invites", async () => {
    const fid = newId();
    db.prepare("insert into family (id, name, created_at) values (?, 'Mistake', ?)").run(fid, Date.now());
    const me = member(fid, "admin");
    const code = await codeOf(me, fid, "caretaker");
    as(me, fid);
    await settle(deleteEmptyFamily());
    expect(await canJoin(code, fid)).toBe(false);
  });

  it("a household closed when its only employer joins another takes no one in either", async () => {
    const fid = newId();
    db.prepare("insert into family (id, name, created_at) values (?, 'Mistake', ?)").run(fid, Date.now());
    const me = member(fid, "admin");
    const old = await codeOf(me, fid, "caretaker");
    const h = household();
    const join = await codeOf(h.admin, h.familyId, "caretaker");
    as(me);
    await settle(joinFamily(join, form({ name: "Sari" })));
    expect(row(me.memberId).active).toBe(0);
    expect(await canJoin(old, fid)).toBe(false);
  });

  it("invites created by other members of the same household still work", async () => {
    const h = household();
    const boss2 = member(h.familyId, "admin");
    const mine = await codeOf(h.admin, h.familyId, "caretaker");
    const theirs = await codeOf(boss2, h.familyId, "caretaker");
    as(boss2, h.familyId);
    await removeMember(h.admin.memberId);
    expect(await canJoin(mine, h.familyId)).toBe(false);
    expect(await canJoin(theirs, h.familyId)).toBe(true);
  });

  it("the removed member's invites in a different household still work", async () => {
    const a = household("A");
    const b = household("B");
    const boss2 = member(a.familyId, "admin");
    // The same person is an employer in both households.
    const inB = member(b.familyId, "admin");
    db.prepare("update member set user_id = ? where id = ?").run(a.admin.userId, inB.memberId);
    const codeA = await codeOf(a.admin, a.familyId, "caretaker");
    const codeB = await codeOf({ userId: a.admin.userId, memberId: inB.memberId }, b.familyId, "caretaker");
    as(boss2, a.familyId);
    await removeMember(a.admin.memberId);
    expect(await canJoin(codeA, a.familyId)).toBe(false);
    expect(await canJoin(codeB, b.familyId)).toBe(true);
    expect(row(inB.memberId).active).toBe(1);
  });

  it("removing a caretaker who created no invites changes nothing else", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    const before = db.prepare("select * from invite order by code").all();
    as(h.admin, h.familyId);
    await removeMember(h.caretaker.memberId);
    expect(row(h.caretaker.memberId).active).toBe(0);
    expect(db.prepare("select * from invite order by code").all()).toEqual(before);
    expect(await canJoin(code, h.familyId)).toBe(true);
  });
});

describe("one household cannot touch another", () => {
  it("an employer cannot remove or re-role a member of another family", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, a.familyId);
    await removeMember(b.caretaker.memberId);
    await changeRole(b.caretaker.memberId, "admin");
    await removeMember(b.admin.memberId);
    await changeRole(b.admin.memberId, "caretaker");
    expect(row(b.caretaker.memberId)).toMatchObject({ role: "caretaker", active: 1 });
    expect(row(b.admin.memberId)).toMatchObject({ role: "admin", active: 1 });
  });

  it("naming family B in the cookie does not make A's employer an employer of B", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, b.familyId);
    await removeMember(b.caretaker.memberId);
    await createInvite("admin");
    expect(row(b.caretaker.memberId).active).toBe(1);
    expect(invites(b.familyId)).toBe(0);
    expect(invites(a.familyId)).toBe(1);
  });

  it("switchFamily to a family you are not in is ignored", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, a.familyId);
    await settle(switchFamily(b.familyId));
    expect(fake.cookies.get("fid")).toBe(a.familyId);
    await settle(switchFamily("does-not-exist"));
    expect(fake.cookies.get("fid")).toBe(a.familyId);
  });

  it("switchFamily works between two families you are in, and not after you are removed", async () => {
    const a = household("A");
    const b = household("B");
    const me2 = member(b.familyId, "caretaker");
    db.prepare("update member set user_id = ? where id = ?").run(a.caretaker.userId, me2.memberId);
    as(a.caretaker, a.familyId);
    await settle(switchFamily(b.familyId));
    expect(fake.cookies.get("fid")).toBe(b.familyId);
    db.prepare("update member set active = 0 where id = ?").run(me2.memberId);
    fake.cookies.set("fid", a.familyId);
    await settle(switchFamily(b.familyId));
    expect(fake.cookies.get("fid")).toBe(a.familyId);
  });

  it("an invite from family A cannot be used to act in B; the role applies only in A", async () => {
    const a = household("A");
    const b = household("B");
    const code = await codeOf(a.admin, a.familyId, "admin");
    const p = newcomer();
    as(p);
    await settle(joinFamily(code, form({ name: "P" })));
    await removeMember(b.caretaker.memberId);
    expect(row(b.caretaker.memberId).active).toBe(1);
    expect(rowsOf(b.familyId, p.userId)).toBe(0);
  });
});

describe("deleteEmptyFamily", () => {
  it("closes a household with only me in it and nothing recorded", async () => {
    const fid = newId();
    db.prepare("insert into family (id, name, created_at) values (?, 'Mistake', ?)").run(fid, Date.now());
    const me = member(fid, "admin");
    as(me, fid);
    expect(await settle(deleteEmptyFamily())).toBe("/home");
    expect(row(me.memberId).active).toBe(0);
  });

  it("refuses while another member is in the household", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await deleteEmptyFamily();
    expect(row(h.admin.memberId).active).toBe(1);
  });

  it("refuses once anything is recorded", async () => {
    const fid = newId();
    db.prepare("insert into family (id, name, created_at) values (?, 'Used', ?)").run(fid, Date.now());
    const me = member(fid, "admin");
    db.prepare("insert into expense (id, family_id, member_id, amount, category, spent_at, created_at) values (?, ?, ?, 10, 'food', ?, ?)")
      .run(newId(), fid, me.memberId, Date.now(), Date.now());
    as(me, fid);
    await deleteEmptyFamily();
    expect(row(me.memberId).active).toBe(1);
  });

  it("a caretaker cannot delete the household", async () => {
    const fid = newId();
    db.prepare("insert into family (id, name, created_at) values (?, 'Solo', ?)").run(fid, Date.now());
    const me = member(fid, "caretaker");
    as(me, fid);
    expect(await settle(deleteEmptyFamily())).toBe("/home");
    expect(row(me.memberId).active).toBe(1);
  });
});

describe("renameMe", () => {
  it("renames only my own member row", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await renameMe(form({ name: "  Mei  " }));
    expect(row(h.caretaker.memberId).name).toBe("Mei");
    expect(row(h.admin.memberId).name).toBe("admin");
  });

  it("an empty name changes nothing", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await renameMe(form({ name: "   " }));
    expect(row(h.caretaker.memberId).name).toBe("caretaker");
  });
});
