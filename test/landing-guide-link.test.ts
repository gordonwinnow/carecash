import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LANDING } from "../src/app/landing-copy";

// The header and footer "guide" link goes to copy.nav.guideHref, else the Chinese employer guide.
describe("landing guide link", () => {
  it("sends Indonesian readers to the Indonesian caregiver guide", () => {
    expect(LANDING.id.nav.guideHref).toBe("/id/panduan/uang-belanja");
  });

  it("points every language at a page that exists", () => {
    for (const copy of Object.values(LANDING)) {
      const href = copy.nav.guideHref ?? "/guide";
      expect(existsSync(join(__dirname, "../src/app", href, "page.tsx")), href).toBe(true);
    }
  });
});
