import { describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { refCode, shownRef } from "@/lib/ref";
import { createFamily } from "@/app/actions";
import { metrics, stalled } from "@/lib/metrics";
import { fake, settle } from "./fake";
import { form } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

// Better Auth's tables are not part of the test database: the columns the metrics read
db.exec(`create table if not exists user (id text primary key, createdAt text, isAnonymous integer, email text);
  create table if not exists session (id text primary key, userId text, updatedAt text);`);

describe("ref codes", () => {
  it("accepts short codes and refuses anything else", () => {
    expect(refCode("threads")).toBe("threads");
    expect(refCode("fb:dec-flyer_2")).toBe("fb:dec-flyer_2");
    for (const bad of ["", "Threads", "a b", "name@mail", "0912345678", "x".repeat(61), "中文", null, undefined]) expect(refCode(bad)).toBeNull();
  });

  it("reports show a stored value that isn't a code as (other)", () => {
    expect(shownRef("threads")).toBe("threads");
    expect(shownRef("(direct)")).toBe("(direct)");
    expect(shownRef(null)).toBeNull();
    expect(shownRef("Call me on 0912")).toBe("(other)");
  });

  it("sign-up stores a well-formed cookie and drops a forged one", async () => {
    const run = async (cookie: string) => {
      fake.user = { id: `u-${Math.random()}`, name: "E", email: "e@test.local" };
      fake.cookies.set("cc_ref", cookie);
      await settle(createFamily(form({ name: "Home" })));
      return db.prepare("select source from family order by rowid desc limit 1").get() as { source: string | null };
    };
    expect((await run("threads")).source).toBe("threads");
    expect((await run("Call me on 0912 345 678")).source).toBeNull();
  });

  it("metrics never show an old stored value that isn't a code", () => {
    const fid = `f-${Math.random()}`;
    db.prepare("insert into family (id, name, created_at, source, demo) values (?, 'X', ?, ?, 0)").run(fid, Date.now() - 3 * 86400e3, "Jane Doe 0912");
    const out = JSON.stringify({ ...metrics(), stalled: stalled() });
    expect(out).not.toContain("Jane");
    expect(out).toContain("(other)");
  });
});
