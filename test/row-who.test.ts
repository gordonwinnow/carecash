import { describe, expect, it } from "vitest";
import { rowWho } from "../src/lib/who";

describe("name on a list row", () => {
  it("is left out when the one active caregiver recorded it", () => {
    expect(rowWho("c1", "Siti", ["c1"])).toBeNull();
  });

  it("shows the employer's name", () => {
    expect(rowWho("e1", "陳先生", ["c1"])).toBe("陳先生");
  });

  it("shows each caregiver's name when there are two", () => {
    expect(rowWho("c1", "Siti", ["c1", "c2"])).toBe("Siti");
    expect(rowWho("c2", "Ani", ["c1", "c2"])).toBe("Ani");
  });

  it("shows the name of a caregiver who has left", () => {
    expect(rowWho("c0", "Dewi", ["c1"])).toBe("Dewi");
  });

  it("shows the recorder's name when no caregiver is active", () => {
    expect(rowWho("e1", "陳先生", [])).toBe("陳先生");
  });

  it("gives nothing for an empty name", () => {
    expect(rowWho("e1", "", ["c1"])).toBeNull();
  });
});
