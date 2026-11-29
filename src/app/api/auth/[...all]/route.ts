import { toNextJsHandler } from "better-auth/next-js";
import { auth, authReady } from "@/lib/auth";

const h = toNextJsHandler(auth);

export async function GET(req: Request) {
  await authReady();
  const res = await h.GET(req);
  // A Google/Apple/LINE sign-in that fails on the way back: log which browser, so the cause can be found
  const to = res.headers.get("location") ?? "";
  if (new URL(req.url).pathname.includes("/callback/") && /[?&]error=/.test(to)) {
    console.warn("[oauth] callback failed", { to, ua: req.headers.get("user-agent"), stateCookie: /state=/.test(req.headers.get("cookie") ?? "") });
  }
  return res;
}
export async function POST(req: Request) {
  await authReady();
  return h.POST(req);
}
