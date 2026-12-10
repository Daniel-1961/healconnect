// SAF-01: the crisis button is on every client page, in every language, and opens the numbers at once.
// It is hidden only inside the professional portal (/pro and /pro/…), never on profile pages or /pro/apply.
import { expect, test } from "@playwright/test";
import { am } from "../../packages/shared/src/i18n/am";
import { en } from "../../packages/shared/src/i18n/en";
import { om } from "../../packages/shared/src/i18n/om";
import { loginWithEmail } from "./helpers";

const LANGS = { en, am, om } as const;

// Public client pages, including a profile page: "/professionals/…" once hid the button by mistake
const ROUTES = [
  "/",
  "/find",
  "/professionals/hanna-girma-3",
  "/match",
  "/self-help",
  "/self-help/breathing",
  "/self-help/check/phq9",
  "/specializations",
  "/facilities",
  "/sponsored",
  "/support",
  "/how-it-works",
  "/privacy",
  "/login",
  "/signup",
  "/pro/apply",
  "/a-page-that-does-not-exist",
];

for (const [lang, text] of Object.entries(LANGS)) {
  test(`crisis button on every client page (${lang})`, async ({ page }) => {
    await page.addInitScript((l) => {
      localStorage.setItem("hc.lang", l);
      localStorage.setItem("hc.langChosen", "1");
    }, lang);
    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.getByRole("button", { name: text.crisis.button }), route).toBeVisible();
    }
  });
}

test("the crisis button opens the emergency numbers straight away, even offline", async ({
  page,
  context,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("hc.lang", "en");
    localStorage.setItem("hc.langChosen", "1");
  });
  await page.goto("/find");
  await context.setOffline(true);
  await page.getByRole("button", { name: en.crisis.button }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: /991/ })).toBeVisible();
  await expect(dialog.getByRole("link", { name: /907/ })).toBeVisible();
  await context.setOffline(false);
});

test("the crisis button is not inside the professional portal", async ({ page }) => {
  await loginWithEmail(page, "pro1@healconnect.et");
  await page.goto("/pro");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: en.crisis.button })).toHaveCount(0);
});
