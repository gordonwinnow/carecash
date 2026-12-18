import { db } from "@/lib/db";
import { limitedBody, sameSite } from "@/lib/body";

/**
 * Timings from real phones (components/speed.tsx): how long a tap took to show the screen, and a save to be stored.
 * Anonymous: only the kind, the screen (ids replaced by :id) and milliseconds. Shown in /api/metrics as "speed".
 */
const insert = db.prepare("insert into rum (at, kind, route, ms) values (?, ?, ?, ?)");
let lastPrune = 0;

function parseJson(raw: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  if (!sameSite(req)) return new Response("Forbidden", { status: 403 });
  // At most 50 small timings are kept, so a body over 16 KB is not read at all
  const raw = await limitedBody(req, 16 * 1024);
  if (!raw) return new Response("Too large", { status: 413 });
  const body = parseJson(raw) as { kind?: unknown; route?: unknown; ms?: unknown }[] | null;
  if (!Array.isArray(body)) return new Response("Bad request", { status: 400 });
  const now = Date.now();
  db.transaction(() => {
    for (const s of body.slice(0, 50)) {
      const ok =
        !!s && typeof s === "object" &&
        (s.kind === "tap" || s.kind === "save") &&
        typeof s.route === "string" && /^\/[a-z0-9/:_-]{0,60}$/.test(s.route) &&
        typeof s.ms === "number" && s.ms >= 0 && s.ms < 60_000;
      if (ok) insert.run(now, s.kind, s.route, Math.round(s.ms as number));
    }
  })();
  // Keep 30 days
  if (now - lastPrune > 3600_000) {
    lastPrune = now;
    db.prepare("delete from rum where at < ?").run(now - 30 * 24 * 3600_000);
  }
  return new Response(null, { status: 204 });
}
