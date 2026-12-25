import { describe, expect, it } from "vitest";
import { isDay } from "@/lib/labs";

describe("a day typed into a Labs date field", () => {
  it("is accepted when the calendar has it", () => {
    for (const d of ["2026-01-01", "2026-12-31", "2028-02-29", "2026-02-28"]) expect(isDay(d)).toBe(true);
  });

  it("is refused when the calendar doesn't have it, instead of moving to the next month", () => {
    for (const d of ["2026-02-31", "2026-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-01-00", "2026-01-32"]) expect(isDay(d)).toBe(false);
  });

  it("is refused when it isn't a date at all", () => {
    for (const d of ["", "2026-1-1", "26-01-01", "2026/01/01", "2026-01-01T00:00", "abcd-ef-gh", null, undefined, 20260101]) expect(isDay(d)).toBe(false);
  });
});
