// Pluggable SMS provider (Prompt 4, FR-22). Add Ethio Telecom / Safaricom adapters by implementing SmsProvider.
import { config } from "../config";
import { logger } from "../lib/logger";

export interface SmsProvider {
  name: string;
  send(to: string, text: string): Promise<{ providerRef?: string }>;
}

/** Dev provider: prints to the console and keeps the last messages in memory for tests. */
class MockSmsProvider implements SmsProvider {
  name = "mock";
  sent: { to: string; text: string }[] = [];
  async send(to: string, text: string) {
    this.sent.push({ to, text });
    if (this.sent.length > 200) this.sent.shift();
    // Dev only: the text is printed so developers can read OTP codes. Never in production.
    if (config.NODE_ENV === "development") console.warn(`[sms:mock] to=${to} :: ${text}`);
    else logger.debug({ to: to.slice(0, 6) + "…" }, "mock sms sent");
    return { providerRef: `mock-${Date.now()}` };
  }
}

export const mockSms = new MockSmsProvider();

export function getSmsProvider(): SmsProvider {
  switch (config.SMS_PROVIDER) {
    case "mock":
    default:
      return mockSms;
  }
}
