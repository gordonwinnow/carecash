import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { householdBalance } from "@/lib/ctx";
import { POST } from "@/app/api/save/route";
import { fake, Redirect } from "./fake";
import { as, count, household } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

const SITE = "carecash.me";

/** A POST to /api/save as the instant forms send it (multipart form), from this site unless told otherwise. */
function save(fields: Record<string, string | Blob>, headers: Record<string, string> = { origin: `https://${SITE}`, host: SITE }) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return POST(new Request(`https://${SITE}/api/save`, { method: "POST", body: fd, headers }));
}

const cid = () => crypto.randomUUID();
// The smallest file that passes the photo check (JPEG magic bytes)
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], "r.jpg", { type: "image/jpeg" });

beforeEach(() => {
  fake.user = null;
  fake.cookies.clear();
});

describe("/api/save: a retried save is saved once", () => {
  it("the same expense cid twice saves one expense", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const id = cid();
    expect((await save({ kind: "expense", cid: id, amount: "120", category: "food" })).status).toBe(200);
    expect((await save({ kind: "expense", cid: id, amount: "120", category: "food" })).status).toBe(200);
    expect(count("expense", "family_id = ?", h.familyId)).toBe(1);
    expect(count("expense", "id = ?", id)).toBe(1);
    expect(householdBalance(h.familyId).spent).toBe(120);
  });

  it("the same cash cid twice saves one handover", async () => {
    const h = household();
    as(h.admin, h.familyId);
    const id = cid();
    await save({ kind: "cash", cid: id, who: h.caretaker.memberId, amount: "3000" });
    await save({ kind: "cash", cid: id, who: h.caretaker.memberId, amount: "3000" });
    expect(count("cash", "family_id = ?", h.familyId)).toBe(1);
    expect(householdBalance(h.familyId).pending).toBe(3000);
  });

  it("a retry with a changed amount does not overwrite the first save", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const id = cid();
    await save({ kind: "expense", cid: id, amount: "120", category: "food" });
    await save({ kind: "expense", cid: id, amount: "999", category: "food" });
    expect(householdBalance(h.familyId).spent).toBe(120);
  });

  it("two different cids save two entries; a malformed cid gets a fresh id each time", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await save({ kind: "expense", cid: cid(), amount: "10", category: "food" });
    await save({ kind: "expense", cid: cid(), amount: "10", category: "food" });
    await save({ kind: "expense", cid: "not-a-uuid", amount: "10", category: "food" });
    await save({ kind: "expense", cid: "not-a-uuid", amount: "10", category: "food" });
    expect(count("expense", "family_id = ?", h.familyId)).toBe(4);
    expect(count("expense", "id = 'not-a-uuid'")).toBe(0);
  });

  // BUG: insertExpense checks the cid, then awaits savePhoto() before inserting. Two overlapping requests with the
  // same cid (a retry sent while the first is still uploading its photo) both pass the check, and the second
  // insert fails on the primary key: one request answers 500 and its photo file is left orphaned on the volume.
  // The money is still saved once, so the ledger is right; the phone shows "failed" for a save that worked.
  it.fails("two overlapping requests with the same cid both succeed (one expense saved)", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const id = cid();
    const fields = () => ({ kind: "expense", cid: id, amount: "120", category: "food", photo: jpeg() });
    const [a, b] = await Promise.all([save(fields()), save(fields())]);
    expect(count("expense", "id = ?", id)).toBe(1);
    expect([a.status, b.status]).toEqual([200, 200]);
  });
});

describe("/api/save: refuses what it should", () => {
  it("refuses a cross-site request, or one without an Origin", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const body = { kind: "expense", cid: cid(), amount: "50", category: "food" };
    expect((await save(body, { origin: "https://evil.example", host: SITE })).status).toBe(403);
    expect((await save(body, { origin: `https://${SITE}.evil.example`, host: SITE })).status).toBe(403);
    expect((await save(body, { origin: `http://${SITE}:8080`, host: SITE })).status).toBe(403);
    expect((await save(body, { host: SITE })).status).toBe(403);
    expect(count("expense", "family_id = ?", h.familyId)).toBe(0);
  });

  it("trusts x-forwarded-host (the proxy's) over host", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const body = { kind: "expense", cid: cid(), amount: "50", category: "food" };
    const r = await save(body, { origin: "https://evil.example", host: "evil.example", "x-forwarded-host": SITE });
    expect(r.status).toBe(403);
    expect((await save(body, { origin: `https://${SITE}`, host: "internal:3000", "x-forwarded-host": SITE })).status).toBe(200);
  });

  // BUG (minor): some browsers send `Origin: null` (privacy redirects, sandboxed frames, file:// pages).
  // `new URL("null")` throws, so the route answers 500 instead of 403. Still refused, nothing saved.
  it.fails("answers 403 (not 500) to Origin: null", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const r = await save({ kind: "expense", cid: cid(), amount: "50", category: "food" }, { origin: "null", host: SITE });
    expect(r.status).toBe(403);
  });

  it("refuses an unknown kind", async () => {
    const h = household();
    as(h.admin, h.familyId);
    expect((await save({ kind: "record", amount: "50" })).status).toBe(400);
  });

  it("sends a signed-out request to sign in and saves nothing", async () => {
    const h = household();
    const before = count("expense");
    const err = await save({ kind: "expense", cid: cid(), amount: "50", category: "food" }).catch((e) => e);
    expect(err).toBeInstanceOf(Redirect);
    expect((err as Redirect).to).toBe("/sign-in");
    expect(count("expense")).toBe(before);
    expect(householdBalance(h.familyId).spent).toBe(0);
  });

  it("refuses cash for a member of another household", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, a.familyId);
    await expect(save({ kind: "cash", cid: cid(), who: b.caretaker.memberId, amount: "1000" })).rejects.toThrow("Unknown member");
    expect(count("cash", "family_id in (?, ?)", a.familyId, b.familyId)).toBe(0);
  });

  it("a caretaker cannot record cash 'from' an employer of another household", async () => {
    const a = household("A");
    const b = household("B");
    as(a.caretaker, a.familyId);
    await expect(save({ kind: "cash", cid: cid(), who: b.admin.memberId, amount: "1000" })).rejects.toThrow("Unknown member");
  });

  it("an expense 'paid by' another household's caretaker lands on the sender's own household, never the other one", async () => {
    const a = household("A");
    const b = household("B");
    as(a.admin, a.familyId);
    await save({ kind: "expense", cid: cid(), payer: b.caretaker.memberId, amount: "300", category: "food" });
    expect(householdBalance(b.familyId).spent).toBe(0);
    expect(count("expense", "member_id = ?", b.caretaker.memberId)).toBe(0);
    expect(householdBalance(a.familyId).spent).toBe(300);
  });

  it("a cid that already belongs to another household's entry changes nothing there", async () => {
    const a = household("A");
    const b = household("B");
    as(b.caretaker, b.familyId);
    const id = cid();
    await save({ kind: "expense", cid: id, amount: "100", category: "food" });
    as(a.caretaker, a.familyId);
    await save({ kind: "expense", cid: id, amount: "5", category: "other" });
    const row = db.prepare("select family_id, amount, category from expense where id = ?").get(id);
    expect(row).toEqual({ family_id: b.familyId, amount: 100, category: "food" });
    expect(householdBalance(a.familyId).spent).toBe(0);
  });

  it("refuses a file that is not an image", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    const bad = new File([new TextEncoder().encode("<script>")], "x.jpg", { type: "image/jpeg" });
    await expect(save({ kind: "expense", cid: cid(), amount: "50", category: "food", photo: bad })).rejects.toThrow("Bad photo");
    expect(count("expense", "family_id = ?", h.familyId)).toBe(0);
  });
});
