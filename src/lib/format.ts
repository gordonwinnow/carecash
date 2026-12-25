export const TZ = "Asia/Taipei";

/** Short money: "$1,240" for Taiwan dollars (the balance card says NTD once), else the currency code. */
export function money(amount: number, currency = "TWD") {
  const n = Math.abs(amount).toLocaleString("en-US", { maximumFractionDigits: 0 });
  const sign = amount < 0 ? "−" : "";
  return currency === "TWD" ? `${sign}$${n}` : `${sign}${currency} ${n}`;
}

export function when(ms: number, lang: string) {
  return new Date(ms).toLocaleString(lang, {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function monthLabel(ms: number, lang: string) {
  return new Date(ms).toLocaleDateString(lang, { timeZone: TZ, year: "numeric", month: "long" });
}

export function monthKey(ms: number) {
  const d = new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
  return d.slice(0, 7);
}

/** Start of the current month in Taiwan time, as epoch ms. */
export function monthStart() {
  return Date.parse(`${today().slice(0, 7)}-01T00:00:00+08:00`);
}

/** A day as YYYY-MM-DD in Taiwan time. */
export function dayKey(ms: number) {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
}

/**
 * A changed date from an edit form: keeps the original moment if the day is unchanged,
 * otherwise noon (Taiwan time) on the chosen day. Future dates are not allowed.
 */
/** A YYYY-MM-DD day the calendar has, from 2000 on (Date.parse would roll 2026-02-31 over to March). */
export function isRealDay(raw: unknown): raw is string {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || raw < "2000-01-01") return false;
  const ms = Date.parse(`${raw}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === raw;
}

export function movedDate(raw: unknown, original: number) {
  const v = String(raw ?? "");
  if (!isRealDay(v) || v === dayKey(original)) return original;
  const ms = Date.parse(`${v}T12:00:00+08:00`);
  return Number.isFinite(ms) && ms <= Date.now() + 86_400_000 ? ms : original;
}

export function today() {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}

export const CATEGORIES = [{ id: "food" }, { id: "daily" }, { id: "transport" }, { id: "medicine" }, { id: "other" }] as const;

export const KINDS = [{ id: "salary" }, { id: "health" }, { id: "other" }] as const;

/** Icon id for a phase 2 record kind (its "other" icon differs from the expense category's). */
export const kindIconId = (kind: string) => (kind === "other" ? "record_other" : kind);

/** Date only, relative while recent: "today", "yesterday", "3 days ago", then "Nov 24". In the reader's language. */
export function day(ms: number, lang: string) {
  const toDay = (t: number) => Date.parse(`${new Date(t).toLocaleDateString("en-CA", { timeZone: TZ })}T00:00:00Z`) / 86_400_000;
  const diff = Math.round(toDay(ms) - toDay(Date.now()));
  if (diff <= 0 && diff > -7) {
    try {
      return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(diff, "day");
    } catch {}
  }
  // Month as a word ("Nov 17"), never 11/17, which reads as a different date in some regions
  return new Date(ms).toLocaleDateString(lang, { timeZone: TZ, month: "short", day: "numeric" });
}
