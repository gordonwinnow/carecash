/** The public address, for absolute links in metadata, the sitemap and social previews. Defaults to carecash.me (also at build time, when secrets are not set). */
export const SITE_URL = (process.env.SITE_URL || "https://carecash.me").replace(/\/$/, "");

/**
 * A path on this site to go to after sign-in (?next=), or /home. Only plain "/…" paths on this site are kept:
 * nothing starting with "//", and no backslash or control character.
 */
export function safeNext(v: string | null | undefined) {
  return v && v.startsWith("/") && !v.startsWith("//") && !/[\\\x00-\x1f\x7f]/.test(v) ? v : "/home";
}
