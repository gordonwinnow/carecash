import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import { createInvite, joinFamily, removeMember } from "@/app/actions";
import SignInPage from "@/app/sign-in/page";
import { fake, settle, timeAt } from "./fake";
import { as, count, form, household, member, type Person } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());
// Only the props the page hands to the sign-in screen are under test, not the screen itself
vi.mock("@/app/sign-in/sign-in", () => ({ SignIn: () => null }));

const CREATED = "2026-12-10T12:00:00+08:00";
const WEEK = 7 * 24 * 3600 * 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  timeAt(CREATED);
});
afterEach(() => vi.useRealTimers());

const newcomer = (): Person => ({ userId: newId(), memberId: "" });
const codeOf = async (p: Person, familyId: string, role: "admin" | "caretaker") => {
  as(p, familyId);
  return createInvite(role);
};
const join = async (p: Person, code: string, name = "New") => {
  as(p);
  return settle(joinFamily(code, form({ name })));
};
const roleIn = (familyId: string, userId: string) =>
  db.prepare("select role, active from member where family_id = ? and user_id = ?").all(familyId, userId);
const invites = (familyId: string) => count("invite", "family_id = ?", familyId);

describe("an invite lasts exactly 7 days", () => {
  it("still works one millisecond before the 7 days are up", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    vi.setSystemTime(new Date(CREATED).getTime() + WEEK - 1);
    const p = newcomer();
    expect(await join(p, code)).toBe("/home");
    expect(roleIn(h.familyId, p.userId)).toEqual([{ role: "caretaker", active: 1 }]);
  });

  it("is refused at the 7-day mark, and nobody is added", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    vi.setSystemTime(new Date(CREATED).getTime() + WEEK);
    const p = newcomer();
    expect(await join(p, code)).toBe(`/join/${code}`);
    expect(count("member", "user_id = ?", p.userId)).toBe(0);
    expect(count("member", "family_id = ?", h.familyId)).toBe(2);
  });

  it("an expired employer invite makes nobody an employer", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "admin");
    timeAt("2027-01-10T12:00:00+08:00");
    const p = newcomer();
    await join(p, code);
    expect(count("member", "family_id = ? and role = 'admin'", h.familyId)).toBe(1);
  });

  it("a refused code does not switch the household she is looking at", async () => {
    const h = household();
    const mine = household("Mine");
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    timeAt("2026-12-20T12:00:00+08:00");
    as(mine.caretaker, mine.familyId);
    await settle(joinFamily(code, form({ name: "Mei" })));
    expect(fake.cookies.get("fid")).toBe(mine.familyId);
  });
});

describe("an invite works once", () => {
  it("an employer invite cannot be used by a second person", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "admin");
    const a = newcomer();
    const b = newcomer();
    await join(a, code);
    expect(await join(b, code)).toBe(`/join/${code}`);
    expect(roleIn(h.familyId, a.userId)).toEqual([{ role: "admin", active: 1 }]);
    expect(count("member", "user_id = ?", b.userId)).toBe(0);
  });

  it("opening the same link again leaves her one member, not two", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    const p = newcomer();
    await join(p, code, "Mei");
    await join(p, code, "Mei");
    expect(roleIn(h.familyId, p.userId)).toEqual([{ role: "caretaker", active: 1 }]);
  });

  it("using one code leaves the household's other codes working", async () => {
    const h = household();
    const first = await codeOf(h.admin, h.familyId, "caretaker");
    const second = await codeOf(h.admin, h.familyId, "caretaker");
    await join(newcomer(), first);
    expect(invites(h.familyId)).toBe(1);
    const p = newcomer();
    await join(p, second);
    expect(roleIn(h.familyId, p.userId)).toEqual([{ role: "caretaker", active: 1 }]);
  });
});

describe("the invite's role is what the joiner gets", () => {
  it("a caretaker invite makes a caretaker for someone new", async () => {
    const h = household();
    const p = newcomer();
    await join(p, await codeOf(h.admin, h.familyId, "caretaker"));
    expect(roleIn(h.familyId, p.userId)).toEqual([{ role: "caretaker", active: 1 }]);
  });

  it("an employer who left and comes back on a caretaker invite comes back as a caretaker", async () => {
    const h = household();
    const boss2 = member(h.familyId, "admin");
    as(h.admin, h.familyId);
    await removeMember(boss2.memberId);
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    await join(boss2, code);
    expect(roleIn(h.familyId, boss2.userId)).toEqual([{ role: "caretaker", active: 1 }]);
    expect(count("member", "family_id = ? and role = 'admin' and active = 1", h.familyId)).toBe(1);
  });

  it("joining one household changes nothing in her other household", async () => {
    const a = household("A");
    const b = household("B");
    const code = await codeOf(a.admin, a.familyId, "caretaker");
    await join(b.admin, code);
    expect(roleIn(b.familyId, b.admin.userId)).toEqual([{ role: "admin", active: 1 }]);
    expect(roleIn(a.familyId, b.admin.userId)).toEqual([{ role: "caretaker", active: 1 }]);
  });
});

describe("who can make an invite", () => {
  it("a demo household cannot", async () => {
    const h = household("Demo");
    db.prepare("update family set demo = 1 where id = ?").run(h.familyId);
    as(h.admin, h.familyId);
    await expect(createInvite("caretaker")).rejects.toThrow("No invites in the demo");
    await expect(createInvite("admin")).rejects.toThrow("No invites in the demo");
    expect(invites(h.familyId)).toBe(0);
  });

  it("someone signed out is sent to sign in, and nothing is stored", async () => {
    const before = count("invite");
    fake.user = null;
    fake.cookies.clear();
    expect(await settle(createInvite("caretaker"))).toBe("/sign-in");
    expect(count("invite")).toBe(before);
  });

  it("someone with no household is sent to start one", async () => {
    const before = count("invite");
    as(newcomer());
    expect(await settle(createInvite("caretaker"))).toBe("/start");
    expect(count("invite")).toBe(before);
  });

  it("someone signed out who opens an invite is sent to sign in and back, and the invite is kept", async () => {
    const h = household();
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    fake.user = null;
    expect(await settle(joinFamily(code, form({ name: "Mei" })))).toBe(`/sign-in?next=/join/${code}`);
    expect(invites(h.familyId)).toBe(1);
  });
});

describe("the sign-in page for an invite link", () => {
  type Props = { next: string; signUp: boolean; invitedBy?: string };
  const page = async (params: { next?: string; mode?: string }) =>
    ((await SignInPage({ searchParams: Promise.resolve(params) })) as { props: Props }).props;
  const signedOut = () => {
    fake.user = null;
    fake.cookies.clear();
  };

  it("names the inviting household and opens account creation", async () => {
    const h = household("Chen family");
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    signedOut();
    expect(await page({ next: `/join/${code}` })).toMatchObject({ next: `/join/${code}`, signUp: true, invitedBy: "Chen family" });
  });

  it("does not name the household once the invite has expired", async () => {
    const h = household("Chen family");
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    vi.setSystemTime(new Date(CREATED).getTime() + WEEK);
    signedOut();
    const props = await page({ next: `/join/${code}` });
    expect(props.invitedBy).toBeUndefined();
    expect(props.signUp).toBe(false);
  });

  it("does not name the household once the invite is used", async () => {
    const h = household("Chen family");
    const code = await codeOf(h.admin, h.familyId, "caretaker");
    await join(newcomer(), code);
    signedOut();
    expect((await page({ next: `/join/${code}` })).invitedBy).toBeUndefined();
  });

  it("an unknown code names no household", async () => {
    signedOut();
    expect(await page({ next: "/join/abcdef123456" })).toMatchObject({ signUp: false, invitedBy: undefined });
  });

  it("?mode=signup opens account creation without an invite", async () => {
    signedOut();
    expect(await page({ mode: "signup" })).toMatchObject({ next: "/home", signUp: true });
  });

  it("someone already signed in goes straight on, and only to a site path", async () => {
    as(newcomer());
    expect(await settle(page({ next: "/join/abcdef123456" }))).toBe("/join/abcdef123456");
    expect(await settle(page({ next: "//example.com" }))).toBe("/home");
  });
});
