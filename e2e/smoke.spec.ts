import { expect, test, type Page } from "@playwright/test";

/** Collects console errors and uncaught page errors so a test can assert there were none. */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test("landing page loads with brand and sign-up call to action", async ({ page }) => {
  const errors = watchErrors(page);
  const res = await page.goto("/");
  expect(res?.status()).toBe(200);
  await expect(page.getByText("CareCash").first()).toBeVisible();
  await expect(page.locator('a[href="/sign-in?mode=signup"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("sign-in page shows the email and password form", async ({ page }) => {
  const res = await page.goto("/sign-in");
  expect(res?.status()).toBe(200);
  await page.getByRole("button", { name: /email/i }).click();
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("public content pages return 200 with the right language", async ({ page }) => {
  const guide = await page.goto("/guide");
  expect(guide?.status()).toBe(200);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  const id = await page.goto("/id");
  expect(id?.status()).toBe(200);
  await expect(page.locator("main")).toHaveAttribute("lang", "id");
});

// No anonymous demo exists (/start requires an account), so the first ledger screen is reached by signing up locally.
test("sign up with a test account, reach the app, sign out", async ({ page }) => {
  const stamp = Date.now();
  const email = `e2e-${stamp}@example.test`;
  const password = `pw-${stamp}-e2e`;
  await page.goto("/sign-in?mode=signup");
  await page.locator('input[autocomplete="name"]').fill("E2E Tester");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await page.waitForURL("**/start");
  await page.locator("#name").fill("E2E Family");
  await page.getByRole("button", { name: "Create family" }).click();
  await page.waitForURL("**/home");
  await expect(page.locator("main")).toBeVisible();

  await page.goto("/start");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/sign-in");
});
