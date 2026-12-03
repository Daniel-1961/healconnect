import { expect, type Page } from "@playwright/test";
import { createHmac } from "node:crypto";

export const API = process.env.API_URL ?? "http://localhost:4000";
export const ADMIN = process.env.ADMIN_URL ?? "http://localhost:5174";
export const PASSWORD = "Passw0rd!";

/** English UI, language already chosen (skips the first-visit language screen). */
export async function english(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("hc.lang", "en");
    localStorage.setItem("hc.langChosen", "1");
  });
}

export async function loginWithEmail(page: Page, email: string) {
  await english(page);
  await page.goto("/login");
  await page.getByRole("tab", { name: "Email" }).click();
  await page.locator("input[type=email]").fill(email);
  await page.locator("input[type=password]").fill(PASSWORD);
  await page.locator("form button[type=submit]").click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Reads the OTP from the mock SMS provider (development-only helper). */
export async function lastSmsCode(phone: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${API}/dev/sms/last?to=${encodeURIComponent(phone)}`);
    const { text } = (await r.json()) as { text: string | null };
    const m = text?.match(/\b(\d{6})\b/);
    if (m) return m[1]!;
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error("No SMS code received");
}

export function totp(secret: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "")) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Admin login. The seed turns two-step login off, so the first login sets it up. */
export async function adminLogin(page: Page, email = "admin@healconnect.et") {
  await page.addInitScript(() => localStorage.setItem("hc.lang", "en"));
  await page.goto(`${ADMIN}/login`);
  await page.locator("input[type=email]").fill(email);
  await page.locator("input[type=password]").fill(PASSWORD);
  await page.locator("button[type=submit]").click();
  const secret = (await page.locator("code").innerText()).trim();
  await page.locator("input[autocomplete=one-time-code]").fill(totp(secret));
  await page.locator("button[type=submit]").click();
  await expect(page).not.toHaveURL(/\/login/);
}
