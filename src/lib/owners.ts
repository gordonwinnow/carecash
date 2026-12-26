import "server-only";
import { db } from "./db";

/** The addresses in OWNER_EMAILS (comma separated, a server secret), lower case. */
export function ownerEmails() {
  return (process.env.OWNER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

/** Sign-in methods whose provider checks that the person holds the email address. */
const PROVEN = ["google", "apple"];

/**
 * Whether this account holds its email address by a proven sign-in: the provider marked the address verified, and
 * the account was created by that Google or Apple sign-in (its sign-in row dates from the account's first minute).
 * So an account someone opened first with a password, for an address they don't hold, never counts, whatever is
 * joined to it or taken off it later; nor does a Google account on an address Google never verified.
 * Fails closed: any error reads as no.
 */
export function provenEmail(userId: string): boolean {
  try {
    const row = db
      .prepare(
        `select 1 from user u join account s on s.userId = u.id
         where u.id = ? and u.emailVerified = 1 and s.providerId in (${PROVEN.map(() => "?").join(",")})
           and abs(julianday(s.createdAt) - julianday(u.createdAt)) * 86400 < 60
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
  try {
    const rows = db.prepare(`select id, email from user where lower(email) in (${list.map(() => "?").join(",")})`).all(...list) as { id: string; email: string }[];
    return rows.filter((r) => isOwnerAccount(r)).map((r) => r.id);
  } catch {
    return [];
  }
}
