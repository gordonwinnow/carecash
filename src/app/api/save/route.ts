import { addExpenseInstant, giveCashInstant } from "@/app/actions";
import { limitedBody, sameSite } from "@/lib/body";
import { getUser } from "@/lib/ctx";

/**
 * Background saves from the instant forms (components/instant.tsx). A plain request rather than a server action,
 * so it does not hold up the move to Home: Next.js runs server actions and page changes one after another.
 */
const SAVE = { expense: addExpenseInstant, cash: giveCashInstant } as const;
// The same limit as server actions (next.config.ts): a 9 MB photo plus the other fields
const MAX_BODY = 10 * 1024 * 1024;

export async function POST(req: Request) {
  // Same check server actions make: only this site's own pages may post here
  if (!sameSite(req)) return new Response("Forbidden", { status: 403 });
  // Signed in before anything is read, and never more than the limit
  if (!(await getUser())) return new Response("Unauthorized", { status: 401 });
  const body = await limitedBody(req, MAX_BODY);
  if (!body) return new Response("Too large", { status: 413 });
  const fd = await new Response(body, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
  const kind = String(fd.get("kind"));
  const save = Object.hasOwn(SAVE, kind) ? SAVE[kind as keyof typeof SAVE] : undefined;
  if (!save) return new Response("Unknown kind", { status: 400 });
  await save(fd);
  return Response.json({ ok: true });
}
