import { vi } from "vitest";

/** Who is "signed in" and which cookies the request carries, for the mocked next/headers and @/lib/auth. */
export const fake = {
  user: null as { id: string; name: string; email: string } | null,
  cookies: new Map<string, string>(),
};

/** What the mocked `redirect()` throws, so a test can see where an action sent the user. */
export class Redirect extends Error {
  constructor(public to: string) {
    super(`redirect ${to}`);
  }
}

/** Stand-in for src/lib/auth.ts: a session for `fake.user`, no Better Auth tables needed. */
export function fakeAuth() {
  return {
    auth: { api: { getSession: async () => (fake.user ? { user: fake.user, session: { id: "s" } } : null) } },
    authReady: async () => {},
    providers: { google: false, apple: false, line: false },
  };
}

/** Runs an action and returns where it redirected to (or null), so actions that end in redirect() can be awaited. */
export async function settle(p: Promise<unknown>): Promise<string | null> {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof Redirect) return e.to;
    throw e;
  }
}

export const timeAt = (iso: string) => vi.setSystemTime(new Date(iso));
