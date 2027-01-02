import { describe, expect, it } from "vitest";
import { translate } from "../src/lib/i18n";

describe("Vietnamese: the employer's waiting line", () => {
  it("is in Vietnamese, not the English fallback", () => {
    expect(translate("vi", "waitingFor", { name: "Siti", amount: "$3,000" })).toBe("Đang chờ Siti xác nhận $3,000");
  });
});
