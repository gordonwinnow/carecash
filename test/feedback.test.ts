import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { db, newId } from "@/lib/db";
import { reviewFeedback, sendFeedback } from "@/app/actions";
import { GET, POST } from "@/app/api/feedback/route";
import { deliver } from "@/lib/notify";
import FeedbackPage from "@/app/(app)/feedback/page";
import ReviewFeedback from "@/app/(app)/feedback/review/page";
import { fake, settle } from "./fake";
import { as, count, form, household, type Person } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());
vi.mock("@/lib/notify", async (orig) => ({ ...(await orig<typeof import("@/lib/notify")>()), deliver: vi.fn() }));

const TOKEN = "t".repeat(40);
const pushed = vi.mocked(deliver);

type Row = { id: string; user_id: string; family_id: string | null; name: string | null; body: string; status: string; reply: string | null };
const rowsOf = (userId: string) => db.prepare("select * from feedback where user_id = ?").all(userId) as Row[];
const one = (id: string) => db.prepare("select * from feedback where id = ?").get(id) as Row;
const emailOf = (p: Person) => `${p.userId}@test.local`;

/** Makes this person one of the app's owners (OWNER_EMAILS, a verified account made by a Google sign-in). */
const makeOwner = (...people: Person[]) => {
  for (const p of people) {
    db.prepare("insert or ignore into user (id, email, emailVerified, createdAt) values (?, ?, 1, '2026-01-01T00:00:00.000Z')").run(p.userId, emailOf(p));
    db.prepare(`insert or ignore into account (id, providerId, userId, createdAt) values (?, 'google', ?, '2026-01-01T00:00:00.000Z')`).run(`g-${p.userId}`, p.userId);
  }
  vi.stubEnv("OWNER_EMAILS", people.map(emailOf).join(","));
};

const sent = async (p: Person, familyId: string, body: string) => {
  as(p, familyId);
  await settle(sendFeedback(form({ body })));
  return rowsOf(p.userId).at(-1)!;
};

const list = (query = "", token: string | null = TOKEN) =>
  GET(new Request(`https://carecash.me/api/feedback${query}`, { headers: token === null ? {} : { authorization: `Bearer ${token}` } }));
const answer = (payload: unknown, token: string | null = TOKEN) =>
  POST(new Request("https://carecash.me/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token === null ? {} : { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(payload),
  }));

beforeAll(() => {
  // Better Auth's account table is not part of the test database
  db.exec("create table if not exists user (id text primary key, email text, emailVerified integer not null default 0, createdAt text)");
  db.exec(`create table if not exists account (id text primary key, providerId text not null, userId text not null, createdAt text not null)`);
});
beforeEach(() => pushed.mockClear());
afterEach(() => vi.unstubAllEnvs());

describe("sendFeedback", () => {
  it("stores the text with the sender, their household and their name, as new", async () => {
    const h = household();
    const f = await sent(h.caretaker, h.familyId, "  Please add a dark mode  ");
    expect(f).toMatchObject({ user_id: h.caretaker.userId, family_id: h.familyId, name: "caretaker", body: "Please add a dark mode", status: "new", reply: null });
  });

  it("sends the person back to the feedback page with a thank-you", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await settle(sendFeedback(form({ body: "Hi" })))).toBe("/feedback?sent=1");
  });

  it("an empty message stores nothing", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect(await settle(sendFeedback(form({ body: "   " })))).toBe("/feedback");
    expect(rowsOf(h.admin.userId)).toHaveLength(0);
  });

  it("cuts a long message at 4000 characters", async () => {
    const h = household();
    const f = await sent(h.admin, h.familyId, "x".repeat(5000));
    expect(f.body).toHaveLength(4000);
  });

  it("needs a signed-in person with a household", async () => {
    fake.user = null;
    fake.cookies.clear();
    expect(await settle(sendFeedback(form({ body: "Hi" })))).toBe("/sign-in");
    as({ userId: newId(), memberId: "" });
    expect(await settle(sendFeedback(form({ body: "Hi" })))).toBe("/start");
    expect(count("feedback", "body = 'Hi' and user_id = ?", fake.user!.id)).toBe(0);
  });

  it("is filed under the household picked, not one named in a cookie the sender is not in", async () => {
    const a = household("A");
    const b = household("B");
    const f = await sent(a.admin, b.familyId, "From A");
    expect(f.family_id).toBe(a.familyId);
  });

  it("tells the owners, but not an owner about their own message", async () => {
    const h = household();
    const boss = household("Owner's");
    makeOwner(boss.admin);
    await sent(h.caretaker, h.familyId, "Something broke");
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(pushed.mock.calls[0][0]).toBe(boss.admin.userId);
    expect(pushed.mock.calls[0][1]).toBe("/feedback/review");
    pushed.mockClear();
    await sent(boss.admin, boss.familyId, "Note to self");
    expect(pushed).not.toHaveBeenCalled();
  });

  it("tells nobody when no owners are set", async () => {
    const h = household();
    await sent(h.caretaker, h.familyId, "Hello");
    expect(pushed).not.toHaveBeenCalled();
  });
});

describe("reviewFeedback", () => {
  it("an owner sets a status and a reply, and the sender is told", async () => {
    const h = household();
    const boss = household("Owner's");
    makeOwner(boss.admin);
    const f = await sent(h.caretaker, h.familyId, "Dark mode please");
    pushed.mockClear();
    as(boss.admin, boss.familyId);
    expect(await settle(reviewFeedback(f.id, form({ status: "planned", reply: "  Soon  " })))).toBe("/feedback/review");
    expect(one(f.id)).toMatchObject({ status: "planned", reply: "Soon", body: "Dark mode please", user_id: h.caretaker.userId });
    expect(pushed).toHaveBeenCalledTimes(1);
    expect(pushed.mock.calls[0][0]).toBe(h.caretaker.userId);
  });

  it("saving the same status and reply again does not tell the sender twice", async () => {
    const h = household();
    const boss = household("Owner's");
    makeOwner(boss.admin);
    const f = await sent(h.caretaker, h.familyId, "Idea");
    as(boss.admin, boss.familyId);
    await settle(reviewFeedback(f.id, form({ status: "done", reply: "Shipped" })));
    pushed.mockClear();
    await settle(reviewFeedback(f.id, form({ status: "done", reply: "Shipped" })));
    expect(pushed).not.toHaveBeenCalled();
  });

  it("an employer who is not an owner cannot review, not even feedback from their own household", async () => {
    const h = household();
    const boss = household("Owner's");
    makeOwner(boss.admin);
    const f = await sent(h.caretaker, h.familyId, "Idea");
    as(h.admin, h.familyId);
    await expect(reviewFeedback(f.id, form({ status: "declined", reply: "No" }))).rejects.toThrow("Not allowed");
    expect(one(f.id)).toMatchObject({ status: "new", reply: null });
  });

  it("nobody can review when no owners are set", async () => {
    const h = household();
    const f = await sent(h.caretaker, h.familyId, "Idea");
    as(h.admin, h.familyId);
    await expect(reviewFeedback(f.id, form({ status: "done" }))).rejects.toThrow("Not allowed");
    fake.user = null;
    await expect(reviewFeedback(f.id, form({ status: "done" }))).rejects.toThrow("Not allowed");
    expect(one(f.id).status).toBe("new");
  });

  it("refuses a made-up status", async () => {
    const h = household();
    makeOwner(h.admin);
    const f = await sent(h.caretaker, h.familyId, "Idea");
    as(h.admin, h.familyId);
    await expect(reviewFeedback(f.id, form({ status: "urgent" }))).rejects.toThrow("Bad status");
    expect(one(f.id).status).toBe("new");
  });

  it("a blank reply is stored as no reply, and a long one is cut at 4000 characters", async () => {
    const h = household();
    makeOwner(h.admin);
    const f = await sent(h.caretaker, h.familyId, "Idea");
    as(h.admin, h.familyId);
    await settle(reviewFeedback(f.id, form({ status: "doing", reply: "   " })));
    expect(one(f.id).reply).toBeNull();
    await settle(reviewFeedback(f.id, form({ status: "doing", reply: "r".repeat(5000) })));
    expect(one(f.id).reply).toHaveLength(4000);
  });

  it("changes only the feedback it names", async () => {
    const h = household();
    makeOwner(h.admin);
    const a = await sent(h.caretaker, h.familyId, "First");
    const b = await sent(h.caretaker, h.familyId, "Second");
    as(h.admin, h.familyId);
    await settle(reviewFeedback(a.id, form({ status: "done", reply: "Yes" })));
    expect(one(b.id)).toMatchObject({ status: "new", reply: null });
  });
});

describe("the feedback pages", () => {
  const myPage = async () => renderToStaticMarkup(await FeedbackPage({ searchParams: Promise.resolve({}) }));

  it("shows a person only what they sent, not what others in their household or elsewhere sent", async () => {
    const a = household("A");
    const b = household("B");
    await sent(a.admin, a.familyId, "Sent by the employer");
    await sent(b.caretaker, b.familyId, "Sent from another household");
    await sent(a.caretaker, a.familyId, "Sent by me");
    const html = await myPage();
    expect(html).toContain("Sent by me");
    expect(html).not.toContain("Sent by the employer");
    expect(html).not.toContain("Sent from another household");
  });

  it("the review page sends anyone who is not an owner back to their own feedback", async () => {
    const h = household();
    await sent(h.caretaker, h.familyId, "Idea");
    as(h.admin, h.familyId);
    expect(await settle(ReviewFeedback())).toBe("/feedback");
    makeOwner(household("Owner's").admin);
    as(h.admin, h.familyId);
    expect(await settle(ReviewFeedback())).toBe("/feedback");
  });

  it("the review page shows an owner feedback from every household", async () => {
    const a = household("A");
    const b = household("B");
    makeOwner(a.admin);
    await sent(a.caretaker, a.familyId, "From household A");
    await sent(b.caretaker, b.familyId, "From household B");
    as(a.admin, a.familyId);
    const html = renderToStaticMarkup(await ReviewFeedback());
    expect(html).toContain("From household A");
    expect(html).toContain("From household B");
  });
});

describe("/api/feedback: its own token", () => {
  it("is off when no token is set, or the token is shorter than 32 characters", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", "");
    expect((await list("", "")).status).toBe(401);
    expect((await list()).status).toBe(401);
    vi.stubEnv("FEEDBACK_TOKEN", "short-token");
    expect((await list("", "short-token")).status).toBe(401);
    expect((await answer({ id: "x", status: "done" }, "short-token")).status).toBe(401);
  });

  it("refuses a missing or wrong token, for reading and for answering", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", TOKEN);
    const h = household();
    const f = await sent(h.caretaker, h.familyId, "Private idea");
    expect((await list("", null)).status).toBe(401);
    expect((await list("", "u".repeat(40))).status).toBe(401);
    expect((await list("", TOKEN + "x")).status).toBe(401);
    expect((await answer({ id: f.id, status: "done", reply: "x" }, null)).status).toBe(401);
    expect((await answer({ id: f.id, status: "done", reply: "x" }, "u".repeat(40))).status).toBe(401);
    expect(one(f.id)).toMatchObject({ status: "new", reply: null });
  });

  it("does not accept METRICS_TOKEN", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", TOKEN);
    vi.stubEnv("METRICS_TOKEN", "m".repeat(40));
    expect((await list("", "m".repeat(40))).status).toBe(401);
  });

  it("lists feedback without the sender's account or household id", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", TOKEN);
    const h = household();
    const f = await sent(h.caretaker, h.familyId, "Listed idea");
    const res = await list();
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Record<string, unknown>[];
    const mine = rows.find((r) => r.id === f.id)!;
    expect(mine).toMatchObject({ body: "Listed idea", name: "caretaker", status: "new" });
    expect(typeof mine.created).toBe("string");
    for (const r of rows) {
      expect(r).not.toHaveProperty("user_id");
      expect(r).not.toHaveProperty("family_id");
    }
  });

  it("filters by status, with open meaning new, planned or doing", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", TOKEN);
    const h = household();
    const a = await sent(h.caretaker, h.familyId, "A");
    const b = await sent(h.caretaker, h.familyId, "B");
    const c = await sent(h.caretaker, h.familyId, "C");
    await answer({ id: b.id, status: "doing" });
    await answer({ id: c.id, status: "declined" });
    const ids = async (q: string) => ((await (await list(q)).json()) as { id: string }[]).map((r) => r.id);
    const open = await ids("?status=open");
    expect(open).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(open).not.toContain(c.id);
    expect(await ids("?status=declined")).toContain(c.id);
    expect(await ids("?status=declined")).not.toContain(a.id);
  });

  it("answers feedback with the right token, and the sender is told", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", TOKEN);
    const h = household();
    const f = await sent(h.caretaker, h.familyId, "Idea");
    pushed.mockClear();
    const res = await answer({ id: f.id, status: "planned", reply: "Next month" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(one(f.id)).toMatchObject({ status: "planned", reply: "Next month" });
    expect(pushed.mock.calls.map((c) => c[0])).toEqual([h.caretaker.userId]);
  });

  it("refuses an answer with no id or status, a made-up status, or an unknown id", async () => {
    vi.stubEnv("FEEDBACK_TOKEN", TOKEN);
    const h = household();
    const f = await sent(h.caretaker, h.familyId, "Idea");
    expect((await answer({ status: "done" })).status).toBe(400);
    expect((await answer({ id: f.id })).status).toBe(400);
    expect((await answer({ id: f.id, status: "urgent" })).status).toBe(400);
    expect((await answer({ id: "no-such-id", status: "done" })).status).toBe(404);
    expect(one(f.id).status).toBe("new");
  });
});
