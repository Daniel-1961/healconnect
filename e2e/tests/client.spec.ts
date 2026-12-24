// Client journeys: sign up with OTP, search and filter, get matched, book and pay, refund, review.
import { expect, test } from "@playwright/test";
import { english, lastSmsCode, loginWithEmail } from "./helpers";

test("sign up with a phone number and a one-time code, without giving a real name", async ({ page }) => {
  await english(page);
  const phone = `+2519115${String(Date.now()).slice(-5)}`;
  await page.goto("/signup");
  await page.locator("input[type=tel]").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.locator("input[autocomplete=one-time-code]").fill(await lastSmsCode(phone));
  await page.getByRole("button", { name: "Verify" }).click();
  await page.locator("input[autocomplete=nickname]").fill("Morning Light");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("checkbox").first().click();
  await page.getByRole("button", { name: "Create your account" }).click();
  // Wait until sign-up has finished and the app has moved on, before opening the account page
  await expect(page).not.toHaveURL(/\/signup/);
  await page.goto("/account");
  await expect(page.locator("input[value='Morning Light']")).toBeVisible();
});

test("search and filter professionals", async ({ page }) => {
  await english(page);
  await page.goto("/find");
  const count = page.getByText(/\d+ professionals?/).first();
  await expect(count).toBeVisible();
  const before = await count.innerText();
  await page.getByRole("searchbox").or(page.locator("input[type=search]")).first().fill("anxiety");
  await page.keyboard.press("Enter");
  await expect(count).not.toHaveText(before);
  await expect(page.locator("article").first()).toBeVisible();
});

test("get matched: answer the questions and see suggestions", async ({ page }) => {
  await english(page);
  await page.goto("/match");
  await page.getByRole("button", { name: /start/i }).click();
  // Answer every question with the first choice. The page says how many questions there are;
  // each click waits for the button to be ready, so slow machines do not skip a step.
  const progress = page.getByText(/^Question \d+ of \d+$/);
  const total = Number((await progress.innerText()).match(/of (\d+)/)![1]);
  for (let i = 1; i <= total; i++) {
    await expect(progress).toHaveText(`Question ${i} of ${total}`);
    await page.getByRole("main").getByRole("radio").first().click();
    await page.getByRole("button", { name: i === total ? "Done" : "Next", exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: "Professionals who may be a good fit" })).toBeVisible({
    timeout: 15_000,
  });
});

test("book a session and pay with the mock provider", async ({ page }) => {
  await loginWithEmail(page, "client3@example.com");
  await page.goto("/book/hanna-girma-3");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("group", { name: "Available times" }).getByRole("button").first().click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: /^Pay / }).click();
  await page.waitForURL(/\/pay\/mock/);
  await page.getByRole("button", { name: "Pay now (test)" }).click();
  await page.waitForURL(/\/confirmed/);
  await page.goto("/bookings");
  await expect(page.getByText(/Confirmed|Waiting for the professional/).first()).toBeVisible();
});

test("cancel a session more than 24 hours ahead and get a full refund", async ({ page }) => {
  await loginWithEmail(page, "client1@example.com");
  await page.goto("/bookings");
  // The seed gives client1 a demo session 20 minutes from now (listed first) and one 2 days ahead (last)
  await page.getByRole("button", { name: "Cancel" }).last().click();
  const dialog = page.getByRole("dialog");
  // More than 24 hours before the session: 100% back (SRS refund policy)
  await expect(dialog.getByText("You will get 100% back.")).toBeVisible();
  await dialog.getByRole("button", { name: "Yes, cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("tab", { name: "Past" }).click();
  await expect(page.getByText(/Refunded|Cancelled/).first()).toBeVisible();
});

test("leave a review after a completed session", async ({ page }) => {
  await loginWithEmail(page, "client4@example.com"); // the seed leaves this completed session unrated;
  await page.goto("/bookings");
  await page.getByRole("tab", { name: "Past" }).click();
  await page.getByRole("button", { name: "Rate your session" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "5" }).click();
  await dialog.locator("textarea").fill("Kind, patient and very helpful.");
  await dialog.getByRole("button", { name: "Send review" }).click();
  await expect(dialog.getByText(/Thank you/)).toBeVisible();
});

test("a session that was already rated has no rate button", async ({ page }) => {
  await loginWithEmail(page, "client1@example.com");
  await page.goto("/bookings");
  await page.getByRole("tab", { name: "Past" }).click();
  await expect(
    page
      .getByRole("button", { name: "Book a follow-up" })
      .or(page.getByText(/Completed/))
      .first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Rate your session" })).toHaveCount(0);
});
