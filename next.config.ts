import type { NextConfig } from "next";

/**
 * Response headers for every page and route.
 * Stage 1 (this file): the simple headers are on; the content policy is sent as Report-Only, so a browser only
 * logs what it would block and nothing breaks. Stage 2 switches it to Content-Security-Policy once the logs are
 * clean. Stage 3 adds Strict-Transport-Security, short first, then long.
 */
const contentPolicy = [
  "default-src 'self'",
  // Next.js inlines its start-up scripts and styles; nonces come later if the policy is tightened further.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy-Report-Only", value: contentPolicy },
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["better-sqlite3"],
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
    // Keep visited pages on the phone for a minute so going back to a tab is instant (default is 0: refetch every tap).
    // Saving anything still refreshes them at once (actions call revalidatePath("/", "layout")).
    staleTimes: { dynamic: 60 },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
