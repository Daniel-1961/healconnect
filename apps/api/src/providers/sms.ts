// Pluggable SMS provider (Prompt 4, FR-22). Each adapter implements SmsProvider; getSmsProvider() picks one.
// Message text is never logged by the real adapter (one-time codes, appointment times).
import IORedis from "ioredis";
import { config } from "../config";
import { logger } from "../lib/logger";

export interface SmsProvider {
  name: string;
  send(to: string, text: string): Promise<{ providerRef?: string }>;
}

/** A send that failed. `retryable` is false when trying again cannot help (bad number, no balance, bad key). */
export class SmsError extends Error {
  constructor(
    message: string,
    public code: string,
    public retryable: boolean,
  ) {
    super(message);
    this.name = "SmsError";
  }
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

// ---------- SMSEthiopia (https://smsethiopia.com/#/landing/docs/api-v2) ----------

/** Ethio Telecom mobile number in the form SMSEthiopia accepts (2519XXXXXXXX), or null. */
export function toEthioMsisdn(phone: string): string | null {
  const m = /^(?:\+?251|0)?(9\d{8})$/.exec(phone.replace(/[\s()-]/g, ""));
  return m ? `251${m[1]}` : null;
}

const mask = (msisdn: string) => `${msisdn.slice(0, 5)}…${msisdn.slice(-2)}`;
const addisDay = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa" }).format(d);

/** Counts messages per day, shared by every API and worker process through Redis. */
export interface DailyCounter {
  increment(day: string): Promise<number>;
}

class RedisDailyCounter implements DailyCounter {
  private redis?: IORedis;
  private local = new Map<string, number>(); // only if Redis is down: the cap still holds per process
  async increment(day: string) {
    try {
      if (!this.redis) {
        this.redis = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: 1 });
        this.redis.on("error", () => undefined); // logged by the queue connection; avoid unhandled events
      }
      const key = `sms:sent:${day}`;
      const n = await this.redis.incr(key);
      if (n === 1) await this.redis.expire(key, 2 * 86400);
      return n;
    } catch {
      const n = (this.local.get(day) ?? 0) + 1;
      this.local.set(day, n);
      return n;
    }
  }
}

/** At most `max` requests in flight; the rest wait their turn. */
class Limiter {
  private active = 0;
  private waiting: (() => void)[] = [];
  constructor(private max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active < this.max) this.active++;
    else await new Promise<void>((r) => this.waiting.push(r)); // the finishing request hands over its slot
    try {
      return await fn();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}

// Business errors come back as HTTP 400 with "... Error Code :: 10007"
const SMSETHIOPIA_ERRORS: Record<string, string> = {
  "10000": "Invalid phone number",
  "10002": "SMSEthiopia campaign not activated",
  "10005": "SMSEthiopia SMS balance used up",
  "10006": "SMSEthiopia sender ID not approved yet",
  "10007": "Number not whitelisted on the SMSEthiopia test campaign",
};

export interface SmsEthiopiaOptions {
  apiKey: string;
  apiUrl: string;
  dailyMax: number;
  concurrency: number;
  /** When set, only these numbers get real SMS; the others go to `fallback` (local and staging). */
  testPhones: string[];
  fallback: SmsProvider;
  counter?: DailyCounter;
  timeoutMs?: number;
}

export class SmsEthiopiaProvider implements SmsProvider {
  name = "smsethiopia";
  private limiter: Limiter;
  private counter: DailyCounter;
  private testPhones: Set<string>;

  constructor(private opts: SmsEthiopiaOptions) {
    this.limiter = new Limiter(opts.concurrency);
    this.counter = opts.counter ?? new RedisDailyCounter();
    this.testPhones = new Set(opts.testPhones.map((p) => toEthioMsisdn(p) ?? p));
  }

  async send(to: string, text: string) {
    const msisdn = toEthioMsisdn(to);
    if (this.testPhones.size && (!msisdn || !this.testPhones.has(msisdn))) {
      logger.info({ to: to.slice(0, 6) + "…" }, "sms: not a test phone, sent to the mock instead");
      return this.opts.fallback.send(to, text);
    }
    // SMSEthiopia delivers to Ethio Telecom numbers only (+2519…); Safaricom and foreign numbers are refused
    if (!msisdn)
      throw new SmsError(
        "SMS can only be sent to Ethio Telecom numbers (+2519…)",
        "UNSUPPORTED_NUMBER",
        false,
      );
    if (this.opts.dailyMax > 0 && (await this.counter.increment(addisDay())) > this.opts.dailyMax) {
      logger.error({ max: this.opts.dailyMax }, "sms: daily limit reached, message not sent");
      throw new SmsError("Daily SMS limit reached", "DAILY_LIMIT", false);
    }
    return this.limiter.run(() => this.post(msisdn, text));
  }

  private async post(msisdn: string, text: string) {
    let res: Response;
    try {
      res = await fetch(this.opts.apiUrl, {
        method: "POST",
        headers: { KEY: this.opts.apiKey, "Content-Type": "application/json", Accept: "application/json" },
        // JSON is UTF-8: Amharic is sent as Unicode (70 characters per SMS)
        body: JSON.stringify({ msisdn, text }),
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 15_000),
      });
    } catch (err) {
      throw new SmsError(`SMSEthiopia unreachable: ${(err as Error).message}`, "NETWORK", true);
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok && body.sent === true) {
      const ref = typeof body.id === "string" ? body.id : undefined;
      logger.info({ to: mask(msisdn), ref, segments: body.segments }, "sms sent");
      return { providerRef: ref };
    }
    const err = smsEthiopiaError(res.status, body);
    logger.warn({ to: mask(msisdn), status: res.status, code: err.code }, `sms failed: ${err.message}`);
    throw err;
  }
}

function smsEthiopiaError(status: number, body: Record<string, unknown>): SmsError {
  if (status === 401) return new SmsError("SMSEthiopia refused the API key", "AUTH", false);
  if (status === 429) return new SmsError("SMSEthiopia rate limit", "RATE_LIMIT", true);
  if (status >= 500) return new SmsError(`SMSEthiopia server error (${status})`, "PROVIDER_DOWN", true);
  if (status === 400) {
    const raw = typeof body.error_message === "string" ? body.error_message : "";
    const code = /Error Code\s*::\s*(\d+)/.exec(raw)?.[1];
    if (code) return new SmsError(SMSETHIOPIA_ERRORS[code] ?? raw, `SMSETHIOPIA_${code}`, false);
    // Missing fields come back keyed by field name
    return new SmsError(
      `SMSEthiopia rejected the request: ${raw || Object.values(body).join("; ")}`,
      "BAD_REQUEST",
      false,
    );
  }
  return new SmsError(`SMSEthiopia unexpected response (${status})`, "UNKNOWN", true);
}

let smsEthiopia: SmsEthiopiaProvider | undefined;
const smsEthiopiaFromConfig = () =>
  (smsEthiopia ??= new SmsEthiopiaProvider({
    apiKey: config.SMSETHIOPIA_API_KEY,
    apiUrl: config.SMSETHIOPIA_API_URL,
    dailyMax: config.SMS_DAILY_MAX,
    concurrency: config.SMS_CONCURRENCY,
    testPhones: config.SMS_TEST_PHONES.split(",")
      .map((p) => p.trim())
      .filter(Boolean),
    fallback: mockSms,
  }));

export function getSmsProvider(): SmsProvider {
  switch (config.SMS_PROVIDER) {
    case "smsethiopia":
      return smsEthiopiaFromConfig();
    case "mock":
    default:
      return mockSms;
  }
}
