import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db, newId } from "@/lib/db";
import { isOwner } from "@/lib/ctx";
import { ownerUserIds } from "@/lib/feedback";
import StatsPage from "@/app/(app)/stats/page";
import ReviewFeedback from "@/app/(app)/feedback/review/page";
import { Redirect, fake } from "./fake";
import { as, household } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

// Better Auth's tables are not part of the test database: the columns the owner rule reads
beforeAll(() => {
  db.exec("create table if not exists user (id text primary key, email text, emailVerified integer not null default 0, createdAt text)");
  db.exec("create table if not exists account (id text primary key, providerId text not null, userId text not null, createdAt text not null)");
});
afterEach(() => vi.unstubAllEnvs());

const T1 = "2026-12-01T00:00:00.000Z";
const T2 = "2026-12-02T00:00:00.000Z";

/** An account with this address, made at the first sign-in's time, with these sign-ins in order. */
function account(email: string, signIns: [provider: string, at: string][], verified = true) {
  const id = newId();
  db.prepare("insert into user (id, email, emailVerified, createdAt) values (?, ?, ?, ?)").run(id, email, verified ? 1 : 0, signIns[0]?.[1] ?? T1);
  for (const [p, at] of signIns) db.prepare("insert into account (id, providerId, userId, createdAt) values (?, ?, ?, ?)").run(newId(), p, id, at);
  return { id, email };
}
const owners = (...emails: string[]) => vi.stubEnv("OWNER_EMAILS", emails.join(","));
const addr = () => `${newId()}@example.test`;

describe("who counts as an owner", () => {
  it("an owner address that signs in with Google or Apple is an owner", () => {
    const g = account(addr(), [["google", T1]]);
    const a = account(addr(), [["apple", T1]]);
    owners(g.email, a.email);
    expect(isOwner(g)).toBe(true);
    expect(isOwner(a)).toBe(true);
  });

  it("an owner address made with only a password is not an owner, since nothing checked the address", () => {
    const u = account(addr(), [["credential", T1]]);
    owners(u.email);
    expect(isOwner(u)).toBe(false);
  });

  it("a Google account whose address Google never verified is not an owner", () => {
    const u = account(addr(), [["google", T1]], false);
    owners(u.email);
    expect(isOwner(u)).toBe(false);
  });

  it("a password account whose address became verified and then got Google is still not an owner", () => {
    const u = account(addr(), [["credential", T1], ["google", T2]], true);
    owners(u.email);
    expect(isOwner(u)).toBe(false);
  });

  it("a password made first on an owner address stays out after Google is joined to it later", () => {
    const u = account(addr(), [["credential", T1], ["google", T2]]);
    owners(u.email);
    expect(isOwner(u)).toBe(false);
  });

  it("the Google sign-in must date from the account's first minute", () => {
    const within = account(addr(), [["credential", "2026-12-01T00:00:00.000Z"], ["google", "2026-12-01T00:00:59.000Z"]]);
    const after = account(addr(), [["credential", "2026-12-01T00:00:00.000Z"], ["google", "2026-12-01T00:01:01.000Z"]]);
    owners(within.email, after.email);
    expect(isOwner(within)).toBe(true);
    expect(isOwner(after)).toBe(false);
  });

  it("an owner who adds a password after signing in with Google is still an owner", () => {
    const u = account(addr(), [["google", T1], ["credential", T2]]);
    owners(u.email);
    expect(isOwner(u)).toBe(true);
  });

  it("a Google sign-in on an address not in the list is not an owner, in any letter case", () => {
    const u = account(addr(), [["google", T1]]);
    owners(addr());
    expect(isOwner(u)).toBe(false);
    owners(u.email.toUpperCase());
    expect(isOwner(u)).toBe(true);
  });

  it("phone and LINE sign-ins don't prove an address", () => {
    const p = account(addr(), [["phone-number", T1]]);
    const l = account(addr(), [["line", T1]]);
    owners(p.email, l.email);
    expect(isOwner(p)).toBe(false);
    expect(isOwner(l)).toBe(false);
  });

  it("nobody is an owner when no owners are set, or without an id or address", () => {
    const u = account(addr(), [["google", T1]]);
    expect(isOwner(u)).toBe(false);
    owners(u.email);
    expect(isOwner({ email: u.email })).toBe(false);
    expect(isOwner({ id: u.id })).toBe(false);
    expect(isOwner(null)).toBe(false);
  });

  it("the owners told about new feedback follow the same rule", () => {
    const real = account(addr(), [["google", T1]]);
    const early = account(addr(), [["credential", T1], ["google", T2]]);
    owners(real.email, early.email);
    expect(ownerUserIds()).toEqual([real.id]);
  });
});

describe("owner pages", () => {
  it("someone holding a password made first on an owner address is sent away from the stats and the feedback review", async () => {
    const h = household();
    const email = `${h.admin.userId}@test.local`;
    db.prepare("insert into user (id, email, emailVerified, createdAt) values (?, ?, 0, ?)").run(h.admin.userId, email, T1);
    db.prepare("insert into account (id, providerId, userId, createdAt) values (?, 'credential', ?, ?)").run(newId(), h.admin.userId, T1);
    owners(email);
    as(h.admin, h.familyId);
    expect(fake.user?.email).toBe(email);
    await expect(StatsPage()).rejects.toThrow(Redirect);
    await expect(ReviewFeedback()).rejects.toThrow(Redirect);
  });
});
