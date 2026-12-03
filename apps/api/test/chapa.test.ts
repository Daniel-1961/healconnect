// Prompt 23: the real Chapa adapter, with the network replaced. No real money or keys are used.
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPaymentProvider } from "../src/providers/payments";

const chapa = getPaymentProvider("CHAPA");
const SECRET = "test-webhook-secret"; // test/env.ts
const sign = (body: string) => createHmac("sha256", SECRET).update(body).digest("hex");

function fakeFetch(status: number, json: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("Chapa adapter", () => {
  it("initialize sends the documented request and returns the checkout URL", async () => {
    const calls = fakeFetch(200, {
      status: "success",
      data: { checkout_url: "https://checkout.chapa.co/abc" },
    });
    const r = await chapa.initialize({
      reference: "HC-1",
      amount: 1000,
      currency: "ETB",
      description: "HealConnect appointment",
      email: "a@b.et",
      phone: "+251911223344",
      returnUrl: "https://web/r",
      callbackUrl: "https://api/cb",
    });
    expect(r.checkoutUrl).toBe("https://checkout.chapa.co/abc");
    expect(calls[0]!.url).toMatch(/\/transaction\/initialize$/);
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({
      amount: "1000",
      currency: "ETB",
      tx_ref: "HC-1",
      phone_number: "0911223344",
      callback_url: "https://api/cb",
      return_url: "https://web/r",
    });
    // Discreet statement text (FR-16)
    expect(body.customization.description).toBe("HealConnect appointment");
    expect(JSON.stringify(body).toLowerCase()).not.toMatch(/mental|therap|psych/);
  });

  it("initialize fails clearly when Chapa refuses or returns no URL", async () => {
    fakeFetch(400, { message: "Invalid currency" });
    await expect(
      chapa.initialize({
        reference: "HC-2",
        amount: 1,
        currency: "USD",
        description: "x",
        returnUrl: "r",
        callbackUrl: "c",
      }),
    ).rejects.toThrow(/Chapa 400/);
    fakeFetch(200, { data: {} });
    await expect(
      chapa.initialize({
        reference: "HC-3",
        amount: 1,
        currency: "ETB",
        description: "x",
        returnUrl: "r",
        callbackUrl: "c",
      }),
    ).rejects.toThrow(/checkout URL/);
  });

  it("verify maps Chapa's answer to our result", async () => {
    fakeFetch(200, {
      data: {
        status: "success",
        amount: "1000.00",
        currency: "ETB",
        tx_ref: "HC-4",
        reference: "CH123",
        method: "telebirr",
      },
    });
    expect(await chapa.verify("HC-4")).toEqual({
      status: "SUCCESSFUL",
      amount: 1000,
      currency: "ETB",
      reference: "HC-4",
      providerRef: "CH123",
      method: "telebirr",
    });
    fakeFetch(200, { data: { status: "failed", amount: 25, currency: "USD", tx_ref: "HC-5" } });
    expect((await chapa.verify("HC-5")).status).toBe("FAILED");
  });

  it("webhooks: accepts a valid signature (raw body or re-serialized JSON), rejects anything else", () => {
    const raw = '{"tx_ref":"HC-6","status":"success","reference":"CH9"}';
    const ok = chapa.parseWebhook(Buffer.from(raw), { "x-chapa-signature": sign(raw) });
    expect(ok).toEqual({ eventId: "chapa:CH9:success", reference: "HC-6", status: "SUCCESSFUL" });
    // Same payload with different spacing, signed the way Chapa's example does (JSON.stringify of the body)
    const spaced = '{ "tx_ref": "HC-6", "status": "success", "reference": "CH9" }';
    expect(
      chapa.parseWebhook(Buffer.from(spaced), { "chapa-signature": sign(JSON.stringify(JSON.parse(spaced))) })
        ?.reference,
    ).toBe("HC-6");
    // Tampered amount/status, wrong secret, missing signature, broken JSON
    const tampered = raw.replace("success", "failed");
    expect(chapa.parseWebhook(Buffer.from(tampered), { "x-chapa-signature": sign(raw) })).toBeNull();
    expect(
      chapa.parseWebhook(Buffer.from(raw), {
        "x-chapa-signature": createHmac("sha256", "other").update(raw).digest("hex"),
      }),
    ).toBeNull();
    expect(chapa.parseWebhook(Buffer.from(raw), {})).toBeNull();
    expect(chapa.parseWebhook(Buffer.from("not json"), { "x-chapa-signature": sign("not json") })).toBeNull();
  });
});
