import { addExpenseInstant, giveCashInstant } from "@/app/actions";

/**
 * Background saves from the instant forms (components/instant.tsx). A plain request rather than a server action,
 * so it does not hold up the move to Home: Next.js runs server actions and page changes one after another.
 */
const SAVE = { expense: addExpenseInstant, cash: giveCashInstant } as const;

export async function POST(req: Request) {
  // Same check server actions make: only this site's own pages may post here
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return new Response("Forbidden", { status: 403 });
  const fd = await req.formData();
  const save = SAVE[String(fd.get("kind")) as keyof typeof SAVE];
  if (!save) return new Response("Unknown kind", { status: 400 });
  await save(fd);
  return Response.json({ ok: true });
}
