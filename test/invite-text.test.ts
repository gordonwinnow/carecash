import { describe, expect, it } from "vitest";
import { caretakerInvite } from "@/app/(app)/settings/invite";
import { LANGS, translate } from "@/lib/i18n";

const SALARY = "發薪水時你也可以在手機上確認。";

describe("the invite an employer sends a caregiver", () => {
  it("tells her in Chinese what she does and what she gets, before the link", () => {
    expect(caretakerInvite("zh-TW", false)).toBe(
      "你好！我們家用 CareCash 一起記家用金：我給錢時你按「我收到了」，買東西拍收據，我們看到同一個餘額，你也有紀錄。打開連結建立帳號（30 秒、免費、可以用你的語言）：",
    );
  });

  it("names the button by the words she sees on it", () => {
    expect(caretakerInvite("zh-TW", false)).toContain(`「${translate("zh-TW", "iReceived")}」`);
  });

  it("mentions salary only when the family records it here", () => {
    expect(caretakerInvite("zh-TW", true)).toContain(`你也有紀錄。${SALARY}打開連結`);
    expect(caretakerInvite("zh-TW", false)).not.toContain("薪水");
  });

  it("leaves the other languages on today's text, with or without salary", () => {
    for (const { code } of LANGS) {
      const text = caretakerInvite(code, true);
      expect(text).not.toMatch(/[{}]/);
      if (code !== "zh-TW") expect(text).toBe(translate(code, "inviteCaretakerMessage"));
    }
    expect(caretakerInvite("id", true)).toBe("Halo! Kita pakai CareCash untuk mencatat uang belanja bersama. Buka link ini dan buat akun (hanya 30 detik):");
    expect(caretakerInvite("vi", true)).toBe("Xin chào! Gia đình mình dùng CareCash để cùng ghi chép tiền chợ. Mở link này và tạo tài khoản (chỉ 30 giây):");
  });
});
