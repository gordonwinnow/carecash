import { describe, expect, it } from "vitest";
import { isRealDay, movedDate } from "@/lib/format";

const NOON = (d: string) => Date.parse(`${d}T12:00:00+08:00`);

describe("dates typed into cash, expense and record forms", () => {
  it("a real day is taken", () => {
    for (const d of ["2026-01-01", "2026-02-28", "2028-02-29", "2000-01-01"]) expect(isRealDay(d)).toBe(true);
  });

  it("a day the calendar doesn't have is refused, not moved to the next month", () => {
    for (const d of ["2026-02-31", "2026-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-01-00", "2026-99-99"]) expect(isRealDay(d)).toBe(false);
  });

  it("a day before 2000 or not a date is refused", () => {
    for (const d of ["0001-01-01", "1999-12-31", "", "2026-1-1", "2026/01/01", null, 20260101]) expect(isRealDay(d)).toBe(false);
  });

  it("an edit to an impossible day keeps the original moment", () => {
    const original = NOON("2026-12-01");
    expect(movedDate("2026-02-31", original)).toBe(original);
    expect(movedDate("0001-01-01", original)).toBe(original);
    expect(movedDate("2026-11-30", original)).toBe(NOON("2026-11-30"));
  });

});
