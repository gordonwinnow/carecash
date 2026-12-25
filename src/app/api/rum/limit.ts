/**
 * A per-address count for /api/rum, kept in memory: at most MAX requests per WINDOW from one address.
 * Only the count is kept, never stored anywhere; the map is pruned so it cannot grow without bound.
 */
export const MAX = 60;
export const WINDOW = 10 * 60_000;
const MAX_KEYS = 10_000;

const hits = new Map<string, { count: number; windowStart: number }>();

/** The caller's address as Fly sends it, else the first x-forwarded-for entry, else "unknown" */
export function addressOf(req: Request) {
  return req.headers.get("fly-client-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

function prune(now: number) {
  for (const [k, v] of hits) if (now - v.windowStart >= WINDOW) hits.delete(k);
  // Still too many live addresses: drop the oldest (Map keeps insertion order)
  for (const k of hits.keys()) {
    if (hits.size < MAX_KEYS) break;
    hits.delete(k);
  }
}

/** True when this request is within the limit (and counts it) */
export function allow(ip: string, now = Date.now()) {
  if (hits.size >= MAX_KEYS) prune(now);
  const h = hits.get(ip);
  if (!h || now - h.windowStart >= WINDOW) {
    hits.delete(ip);
    hits.set(ip, { count: 1, windowStart: now });
    return true;
  }
  if (h.count >= MAX) return false;
  h.count++;
  return true;
}

/** For tests */
export const _hits = hits;
export { MAX_KEYS };
