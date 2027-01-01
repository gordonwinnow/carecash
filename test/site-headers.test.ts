import { describe, expect, it } from "vitest";
import nextConfig, { securityHeaders } from "../next.config";

const byKey = Object.fromEntries(securityHeaders.map((h) => [h.key, h.value]));

describe("site headers", () => {
  it("apply to every path", async () => {
    const rules = await nextConfig.headers!();
    expect(rules).toEqual([{ source: "/:path*", headers: securityHeaders }]);
  });

  it("turn on the simple headers", () => {
    expect(byKey["X-Content-Type-Options"]).toBe("nosniff");
    expect(byKey["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(byKey["X-Frame-Options"]).toBe("DENY");
  });

  it("send the content policy as report-only for now, with no enforcing copy and no HSTS yet", () => {
    expect(byKey["Content-Security-Policy"]).toBeUndefined();
    expect(byKey["Strict-Transport-Security"]).toBeUndefined();
    const policy = byKey["Content-Security-Policy-Report-Only"];
    for (const rule of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'"]) {
      expect(policy).toContain(rule);
    }
  });

  it("allow no outside origin in the content policy", () => {
    expect(byKey["Content-Security-Policy-Report-Only"]).not.toMatch(/https?:|\*/);
  });
});
