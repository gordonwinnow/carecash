import { db } from "./db";
import { householdBalance } from "./ctx";
import { money } from "./format";
import { translate, type Key, type Lang } from "./i18n";
import { send, subsOf } from "./push";

type Watcher = { id: string; user_id: string; role: string; notify_low: number; low_threshold: number; notify_expense: number; notify_cash: number };

/** Everyone in the family: they all share the one household balance. */
function watchersOf(familyId: string) {
  return db
    .prepare("select id, user_id, role, notify_low, low_threshold, notify_expense, notify_cash from member where family_id = ? and active = 1")
    .all(familyId) as Watcher[];
}

export function deliver(userId: string, url: string, body: (lang: Lang) => string) {
  for (const s of subsOf(userId)) {
    const lang = s.lang as Lang;
    void send(s, { title: translate(lang, "appName"), body: body(lang), url });
  }
}

/**
 * Runs a change to the household's money and then notifies:
 * - anyone with "every expense" or "every deposit" on, when one is added (not the person who added it);
 * - anyone with the low-balance alert on, when money left drops below their number.
 */
export async function watchBalance<R>(
  familyId: string,
  _holderId: string,
  change: () => R | Promise<R>,
  news?: { actorId: string; actorName: string; kind: "expense" | "cash"; amount: number; category?: string },
) {
  const before = householdBalance(familyId).left;
  const result = await change();
  try {
    const after = householdBalance(familyId).left;
    const currency = (db.prepare("select currency from family where id = ?").get(familyId) as { currency: string } | undefined)?.currency ?? "TWD";
    for (const w of watchersOf(familyId)) {
      if (news && w.id !== news.actorId && (news.kind === "expense" ? w.notify_expense : w.notify_cash)) {
        deliver(w.user_id, "/history", (lang) =>
          news.kind === "expense"
            ? translate(lang, "pushExpense", { name: news.actorName, amount: money(news.amount, currency), what: translate(lang, `cat_${news.category}` as Key) })
            : translate(lang, "pushCash", { name: news.actorName, amount: money(news.amount, currency) }),
        );
      }
      // The household's money dropped below this person's line
      if (w.notify_low && after < w.low_threshold && before >= w.low_threshold) {
        deliver(w.user_id, "/home", (lang) => translate(lang, "pushLow", { amount: money(after, currency) }));
      }
    }
  } catch (e) {
    console.error("notify failed", e);
  }
  return result;
}
