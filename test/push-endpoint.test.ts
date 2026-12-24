import { afterEach, describe, expect, it, vi } from "vitest";
import { addDevice } from "@/app/actions";
import { pushEndpointAllowed } from "@/lib/push";
import { as, count, household } from "./seed";

vi.mock("@/lib/auth", async () => (await import("./fake")).fakeAuth());

const keys = { p256dh: "BPub", auth: "secret" };

describe("pushEndpointAllowed: only the browsers' own push services", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://android.googleapis.com/gcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QGx-abc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ])("accepts %s", (url) => {
    expect(pushEndpointAllowed(url)).toBe(true);
  });

  it.each([
    ["another host", "https://example.com/push"],
    ["plain http", "http://fcm.googleapis.com/fcm/send/abc"],
    ["a longer host name", "https://fcm.googleapis.com.example.com/x"],
    ["a look-alike host", "https://notfcm.googleapis.com.example/x"],
    ["a non-default port", "https://fcm.googleapis.com:8443/fcm/send/abc"],
    ["a user name in the address", "https://user@fcm.googleapis.com/fcm/send/abc"],
    ["an IP address", "https://127.0.0.1/x"],
    ["not a URL", "fcm.googleapis.com/fcm/send/abc"],
  ])("refuses %s", (_name, url) => {
    expect(pushEndpointAllowed(url)).toBe(false);
  });
});

describe("addDevice: web push addresses", () => {
  it("saves a subscription from a browser push service", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await addDevice({ kind: "web", endpoint: "https://fcm.googleapis.com/fcm/send/one", keys });
    expect(count("push_sub", "user_id = ?", h.admin.userId)).toBe(1);
  });

  it("refuses any other address and saves nothing", async () => {
    const h = household();
    as(h.admin, h.familyId);
    await expect(addDevice({ kind: "web", endpoint: "https://example.com/push", keys })).rejects.toThrow("Bad device");
    expect(count("push_sub", "user_id = ?", h.admin.userId)).toBe(0);
  });

  it("still accepts an App Store app token", async () => {
    const h = household();
    as(h.caretaker, h.familyId);
    await addDevice({ kind: "apns", token: "a".repeat(64) });
    expect(count("push_sub", "user_id = ? and kind = 'apns'", h.caretaker.userId)).toBe(1);
  });
});

describe("send: only to allowed addresses, also for devices saved earlier", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("web-push");
    vi.resetModules();
  });

  async function pushWith() {
    vi.resetModules();
    vi.stubEnv("VAPID_PUBLIC_KEY", "pub");
    vi.stubEnv("VAPID_PRIVATE_KEY", "priv");
    const sendNotification = vi.fn(async () => ({}));
    vi.doMock("web-push", () => ({ setVapidDetails: vi.fn(), sendNotification }));
    const push = await import("@/lib/push");
    return { push, sendNotification };
  }

  const msg = { title: "t", body: "b", url: "/home" } as never;

  it("sends to a browser push service", async () => {
    const { push, sendNotification } = await pushWith();
    await push.send({ id: "1", kind: "web", endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: JSON.stringify(keys), lang: "en" }, msg);
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it("skips an address that is not a push service", async () => {
    const { push, sendNotification } = await pushWith();
    await push.send({ id: "2", kind: "web", endpoint: "https://example.com/push", keys: JSON.stringify(keys), lang: "en" }, msg);
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
