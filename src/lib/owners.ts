import "server-only";
import { db } from "./db";

/** The addresses in OWNER_EMAILS (comma separated, a server secret), lower case. */
export function ownerEmails() {
  return (process.env.OWNER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

/** Sign-in methods whose provider has checked that the person holds the email address. */
const PROVEN = ["google", "apple"];

/**
 * Whether this account holds its email address by a proven sign-in: it has a Google or Apple sign-in, and no
 * password that was set before it. A password made first, by anyone, for an address they don't hold, is later
 * joined to the real person's Google or Apple sign-in on the same address; that account never counts.
 * Fails closed: any error reads as no.
 */
export function provenEmail(userId: string): boolean {
  try {
    const row = db
      .prepare(
        `select 1 from account s
         where s.userId = ? and s.providerId in (${PROVEN.map(() => "?").join(",")})
           and not exists (
             select 1 from account c where c.userId = s.userId and c.providerId = 'credential' and c.createdAt <= s.createdAt
           )
         limit 1`,
      )
      .get(userId, ...PROVEN);
    return !!row;
  } catch {
    return false;
  }
}

/** The app's owners: an address in OWNER_EMAILS, held by a proven sign-in (see provenEmail). */
export function isOwnerAccount(user: { id?: string | null; email?: string | null } | null | undefined) {
  if (!user?.id || !user.email) return false;
  if (!ownerEmails().includes(user.email.toLowerCase())) return false;
  return provenEmail(user.id);
}

/** Account ids of the app's owners, by the same rule as isOwnerAccount. */
export function ownerUserIds() {
  const list = ownerEmails();
  if (!list.length) return [];
  const rows = db.prepare(`select id, email from user where lower(email) in (${list.map(() => "?").join(",")})`).all(...list) as { id: string; email: string }[];
  return rows.filter((r) => isOwnerAccount(r)).map((r) => r.id);
}
