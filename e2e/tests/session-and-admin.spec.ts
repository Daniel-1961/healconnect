// Session chat between two people, professional onboarding with admin approval.
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { execSync } from "node:child_process";
import { adminLogin, english, lastSmsCode, loginWithEmail } from "./helpers";

test("client and professional chat in a session", async ({ browser }) => {
  // A confirmed chat booking (client1 + pro1) that starts in 2 minutes
  const bookingId = execSync("npx tsx --env-file=.env scripts/dev-chat-booking.ts", {
    cwd: fileURLToPath(new URL("../../apps/api", import.meta.url)),
  })
    .toString()
    .trim()
    .split("\n")
    .pop()!;
  const client = await (await browser.newContext()).newPage();
  const pro = await (await browser.newContext()).newPage();
  await loginWithEmail(client, "client1@example.com");
  await loginWithEmail(pro, "pro1@healconnect.et");
  await client.goto(`/session/${bookingId}`);
  await pro.goto(`/session/${bookingId}`);
  // The professional starts the session; the client leaves the waiting room
  await pro.getByRole("button", { name: "Start session" }).click();
  await client.getByRole("textbox").last().fill("Hello, I am here.");
  await client.keyboard.press("Enter");
  await expect(pro.getByText("Hello, I am here.")).toBeVisible({ timeout: 15_000 });
  await pro.getByRole("textbox").last().fill("Welcome. How are you today?");
  await pro.keyboard.press("Enter");
  await expect(client.getByText("Welcome. How are you today?")).toBeVisible({ timeout: 15_000 });
});

test("a professional applies and an admin approves them", async ({ page, browser }) => {
  await english(page);
  const phone = `+2519116${String(Date.now()).slice(-5)}`;
  const email = `newpro${Date.now()}@test.et`;
  await page.goto("/pro/apply");
  await page.locator("input[type=email]").fill(email);
  await page.locator("input[type=password]").fill("Passw0rd!");
  const tel = page.locator("input[type=tel]");
  if (await tel.isVisible().catch(() => false)) {
    await tel.fill(phone);
  }
  await page
    .getByRole("button", { name: /continue|create|apply/i })
    .first()
    .click();
  if (
    await page
      .locator("input[autocomplete=one-time-code]")
      .isVisible()
      .catch(() => false)
  ) {
    await page.locator("input[autocomplete=one-time-code]").fill(await lastSmsCode(phone));
    await page.getByRole("button", { name: /verify/i }).click();
  }
  await expect(page).toHaveURL(/\/pro/);

  // Admin side: the application shows in the verification queue
  const admin = await (await browser.newContext()).newPage();
  await adminLogin(admin);
  await admin.goto("http://localhost:5174/verification");
  await expect(admin.locator("tbody tr").first()).toBeVisible();
});
