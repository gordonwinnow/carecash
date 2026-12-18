import { db, newId } from "@/lib/db";
import { fake } from "./fake";

export type Seeded = { familyId: string; admin: Person; caretaker: Person };
export type Person = { userId: string; memberId: string };

/** A household with one employer and one caretaker, made straight in the database. */
export function household(name = "Family"): Seeded {
  const familyId = newId();
  const now = Date.now();
  db.prepare("insert into family (id, name, created_at) values (?, ?, ?)").run(familyId, name, now);
  return { familyId, admin: member(familyId, "admin"), caretaker: member(familyId, "caretaker") };
}

export function member(familyId: string, role: "admin" | "caretaker", name: string = role): Person {
  const userId = newId();
  const memberId = newId();
  db.prepare("insert into member (id, family_id, user_id, role, name, created_at) values (?, ?, ?, ?, ?, ?)").run(
    memberId, familyId, userId, role, name, Date.now(),
  );
  return { userId, memberId };
}

/** Signs in as this person, with this household picked (the fid cookie). */
export function as(p: Person, familyId?: string) {
  fake.user = { id: p.userId, name: "Tester", email: `${p.userId}@test.local` };
  fake.cookies.clear();
  if (familyId) fake.cookies.set("fid", familyId);
}

export function form(fields: Record<string, string | Blob>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

export const count = (table: string, where = "1 = 1", ...args: unknown[]) =>
  (db.prepare(`select count(*) as n from ${table} where ${where}`).get(...args) as { n: number }).n;
