// The real SMSEthiopia adapter, with the network replaced. No real SMS is sent and no real key is used.
import { afterEach, describe, expect, it, vi } from "vitest";
import { en } from "@healconnect/shared/i18n";
import { formatVars, render, type NotifyEvent } from "../src/features/notifications/notify";
import {
  SmsEthiopiaProvider,
  SmsError,
  toEthioMsisdn,
  type DailyCounter,
  type SmsProvider,
} from "../src/providers/sms";

function fakeFetch(status: number, json: unknown, delayMs = 0) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

const OK = {
  sent: true,
  id: "01JZX5M8Q3T5V0X8YW9RCB2K7D",
  description: "Accepted for delivery",
  segments: 1,
  status: "ACCEPTED",
};

class MemoryCounter implements DailyCounter {
  n = 0;
  async increment() {
    return ++this.n;
  }
}

function provider(over: Partial<ConstructorParameters<typeof SmsEthiopiaProvider>[0]> = {}) {
  const fallbackSent: string[] = [];
  const fallback: SmsProvider = {
    name: "mock",
    send: async (to) => {
      fallbackSent.push(to);
      return { providerRef: "mock" };
    },
  };
  const p = new SmsEthiopiaProvider({
    apiKey: "test-key",
    apiUrl: "https://smsethiopia.test/api/v2/sms/send",
    dailyMax: 0,
    concurrency: 5,
    testPhones: [],
    fallback,
    counter: new MemoryCounter(),
    ...over,
  });
  return { p, fallbackSent };
}

afterEach(() => vi.unstubAllGlobals());

describe("SMSEthiopia adapter", () => {
  it("sends the documented request (KEY header, msisdn 2519..., text) and returns the message ID", async () => {
    const calls = fakeFetch(200, OK);
    const { p } = provider();
    const r = await p.send("+251911234567", "Your HealConnect code is 123456.");
    expect(r.providerRef).toBe(OK.id);
    expect(calls[0]!.url).toBe("https://smsethiopia.test/api/v2/sms/send");
    expect(calls[0]!.init.method).toBe("POST");
    expect((calls[0]!.init.headers as Record<string, string>).KEY).toBe("test-key");
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      msisdn: "251911234567",
      text: "Your HealConnect code is 123456.",
    });
  });

  it("sends Amharic and Afaan Oromo text unchanged as UTF-8 JSON", async () => {
    const calls = fakeFetch(200, OK);
    const { p } = provider();
    const am = "ማስታወሻ፡ የHealConnect ቀጠሮዎ ነገ በ3:00 ነው።";
    const om = "Yaadachiisa: beellamni HealConnect kee boru sa'aatii 3:00 ti.";
    await p.send("+251911234567", am);
    await p.send("+251911234567", om);
    expect(JSON.parse(calls[0]!.init.body as string).text).toBe(am);
    expect(JSON.parse(calls[1]!.init.body as string).text).toBe(om);
    expect(Buffer.from(calls[0]!.init.body as string, "utf8").toString("utf8")).toContain("ቀጠሮዎ");
  });

  it("accepts the usual ways of writing an Ethio Telecom number and refuses the others", () => {
    expect(toEthioMsisdn("+251911234567")).toBe("251911234567");
    expect(toEthioMsisdn("251911234567")).toBe("251911234567");
    expect(toEthioMsisdn("0911234567")).toBe("251911234567");
    expect(toEthioMsisdn("0911 23 45 67")).toBe("251911234567");
    expect(toEthioMsisdn("+251711234567")).toBeNull(); // Safaricom: not delivered by SMSEthiopia
    expect(toEthioMsisdn("+14155550100")).toBeNull();
  });

  it("refuses numbers it cannot deliver to, without calling the API", async () => {
    const calls = fakeFetch(200, OK);
    const { p } = provider();
    await expect(p.send("+251711234567", "x")).rejects.toMatchObject({
      code: "UNSUPPORTED_NUMBER",
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it("maps the documented error codes; only temporary problems are retryable", async () => {
    const { p } = provider();
    fakeFetch(400, {
      error_message: "recipient is not whitelisted for this starter campaign. Error Code :: 10007",
    });
    await expect(p.send("+251911234567", "x")).rejects.toMatchObject({
      code: "SMSETHIOPIA_10007",
      retryable: false,
    });
    fakeFetch(400, { error_message: "You don't have enough package to send sms. Error Code :: 10005" });
    await expect(p.send("+251911234567", "x")).rejects.toMatchObject({
      code: "SMSETHIOPIA_10005",
      retryable: false,
    });
    fakeFetch(400, { msisdn: "msisdn is mandatory" });
    await expect(p.send("+251911234567", "x")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      retryable: false,
    });
    fakeFetch(401, {});
    await expect(p.send("+251911234567", "x")).rejects.toMatchObject({ code: "AUTH", retryable: false });
    fakeFetch(429, {});
    await expect(p.send("+251911234567", "x")).rejects.toMatchObject({ code: "RATE_LIMIT", retryable: true });
    fakeFetch(503, {});
    await expect(p.send("+251911234567", "x")).rejects.toMatchObject({
      code: "PROVIDER_DOWN",
      retryable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("fetch failed"))),
    );
    const err = await p.send("+251911234567", "x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SmsError);
    expect(err).toMatchObject({ code: "NETWORK", retryable: true });
  });

  it("never puts the message text in the error", async () => {
    fakeFetch(400, { error_message: "Error Code :: 10007" });
    const { p } = provider();
    const err = (await p
      .send("+251911234567", "Your HealConnect code is 654321.")
      .catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain("654321");
  });

  it("stops at the daily cap", async () => {
    const calls = fakeFetch(200, OK);
    const { p } = provider({ dailyMax: 2 });
    await p.send("+251911234567", "1");
    await p.send("+251911234567", "2");
    await expect(p.send("+251911234567", "3")).rejects.toMatchObject({
      code: "DAILY_LIMIT",
      retryable: false,
    });
    expect(calls).toHaveLength(2);
  });

  it("keeps at most SMS_CONCURRENCY requests in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        peak = Math.max(peak, ++inFlight);
        await new Promise((r) => setTimeout(r, 20));
        inFlight--;
        return new Response(JSON.stringify(OK), { status: 200 });
      }),
    );
    const { p } = provider({ concurrency: 3 });
    await Promise.all(Array.from({ length: 10 }, () => p.send("+251911234567", "x")));
    expect(peak).toBe(3);
  });

  it("with test phones set, only those numbers get real SMS; the rest go to the mock", async () => {
    const calls = fakeFetch(200, OK);
    const { p, fallbackSent } = provider({ testPhones: ["0911234567", "0922000000"] });
    await p.send("+251911234567", "real");
    await p.send("+251933333333", "mock");
    await p.send("+14155550100", "mock (diaspora)");
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!.init.body as string).msisdn).toBe("251911234567");
    expect(fallbackSent).toEqual(["+251933333333", "+14155550100"]);
  });
});

// FR-16: SMS and email text is seen on lock screens and shared phones. It must never reveal the kind of care.
describe("notification texts are discreet and readable in every language", () => {
  const SENSITIVE = [
    /mental|therap|psych|counsel|depress|anxi|trauma|addict|suicid|diagnos|psychiat/i,
    /አእምሮ|ስነ-?ልቦና|ሥነ-?ልቦና|ድባቴ|ጭንቀት|ሱስ/, // Amharic: mind, psychology, depression, anxiety, addiction
    /\b(sammuu|xiinsammuu|dhiphina)\b/i, // Afaan Oromo: mind, psychology, stress
  ];
  const events = Object.keys(en.notify) as NotifyEvent[];

  for (const lang of ["en", "am", "om"]) {
    it(`${lang}: no sensitive words, no missing values, no broken characters`, () => {
      const v = formatVars(
        { at: new Date("2026-12-10T07:30:00Z"), amount: "1,200 ETB" },
        lang,
        "Africa/Addis_Ababa",
      );
      for (const event of events) {
        const { title, body } = render(event, lang, v);
        for (const text of [title, body]) {
          for (const re of SENSITIVE) expect(text, `${lang} ${event}`).not.toMatch(re);
          // No placeholder left unfilled, no missing translation key, no U+FFFD replacement character
          expect(text, `${lang} ${event}`).not.toMatch(/\{\{|\}\}|notify\.|�/);
        }
        if (lang === "am") expect(body, `am ${event}`).toMatch(/[ሀ-፿]/); // Ethiopic script
      }
    });
  }
});
