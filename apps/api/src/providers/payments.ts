// Payment provider interface (Prompt 8, SRS section 12). Chapa first (telebirr, CBE Birr, cards), mock for dev.
// To add ArifPay: implement PaymentProvider and register it in getPaymentProvider().
// We never see or store card numbers, PINs or passwords: the client pays on the provider's page.
import crypto from "node:crypto";
import { config } from "../config";
import { safeEqual } from "../lib/crypto";
import { logger } from "../lib/logger";

export type ProviderStatus = "SUCCESSFUL" | "FAILED" | "CANCELLED" | "PENDING";

export interface InitInput {
  reference: string;
  amount: number;
  currency: "ETB" | "USD";
  description: string; // always the discreet text (FR-16)
  email?: string | null;
  phone?: string | null;
  returnUrl: string;
  callbackUrl: string;
}

export interface VerifyResult {
  status: ProviderStatus;
  amount: number;
  currency: "ETB" | "USD";
  reference: string;
  providerRef?: string;
  method?: string;
}

export interface WebhookEvent {
  eventId: string; // used for idempotency
  reference: string;
  status: ProviderStatus;
}

export interface PaymentProvider {
  code: "CHAPA" | "MOCK" | "ARIFPAY";
  initialize(input: InitInput): Promise<{ checkoutUrl: string }>;
  verify(reference: string): Promise<VerifyResult>;
  /** providerRef: the provider's own id for the payment (Chapa refunds by it, not by our tx_ref). */
  refund(
    reference: string,
    amount: number,
    reason: string,
    providerRef?: string | null,
  ): Promise<{ ok: boolean }>;
  /** Returns the parsed event if the signature is valid, otherwise null. */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent | null;
}

const hmac = (secret: string, data: string | Buffer) =>
  crypto.createHmac("sha256", secret).update(data).digest("hex");
const header = (h: Record<string, string | string[] | undefined>, name: string) => {
  const v = h[name];
  return Array.isArray(v) ? v[0] : v;
};
/** Chapa's own error text (for example "Transaction not found"), short and safe to show to staff. */
const chapaMessage = (m: unknown) => {
  const text =
    typeof m === "string" ? m : m && typeof m === "object" ? Object.values(m).flat().join(" ") : "";
  return text ? `: ${text.slice(0, 200)}` : "";
};
const mapChapaStatus = (s: string | undefined): ProviderStatus =>
  s === "success" ? "SUCCESSFUL" : s === "failed" ? "FAILED" : s === "cancelled" ? "CANCELLED" : "PENDING";

// ---------------- Chapa ----------------
class ChapaProvider implements PaymentProvider {
  code = "CHAPA" as const;
  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${config.CHAPA_BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${config.CHAPA_SECRET_KEY}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as T & { message?: unknown };
    if (!res.ok) {
      logger.warn({ path: path.replace(/\/[^/]+$/, "/:ref"), status: res.status }, "chapa error");
      throw new Error(`Chapa ${res.status}${chapaMessage(data.message)}`);
    }
    return data;
  }
  async initialize(i: InitInput): Promise<{ checkoutUrl: string }> {
    try {
      return await this.initializeOnce(i);
    } catch (err) {
      // The email only gets the client a Chapa receipt. Chapa refuses some valid-looking addresses
      // (for example reserved domains), so pay without it rather than block the payment.
      if (i.email && /email/i.test((err as Error).message)) return this.initializeOnce({ ...i, email: null });
      throw err;
    }
  }
  private async initializeOnce(i: InitInput) {
    const data = await this.call<{ data?: { checkout_url?: string } }>("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        amount: String(i.amount),
        currency: i.currency,
        email: i.email ?? undefined,
        phone_number: i.phone?.startsWith("+251") ? `0${i.phone.slice(4)}` : undefined,
        tx_ref: i.reference,
        callback_url: i.callbackUrl,
        return_url: i.returnUrl,
        customization: { title: "HealConnect", description: i.description },
      }),
    });
    if (!data.data?.checkout_url) throw new Error("Chapa did not return a checkout URL");
    return { checkoutUrl: data.data.checkout_url };
  }
  async verify(reference: string): Promise<VerifyResult> {
    const r = await this.call<{
      data?: {
        status?: string;
        amount?: string | number;
        currency?: string;
        tx_ref?: string;
        reference?: string;
        method?: string;
        payment_method?: string;
      };
    }>(`/transaction/verify/${encodeURIComponent(reference)}`);
    const d = r.data ?? {};
    return {
      status: mapChapaStatus(d.status),
      amount: Number(d.amount ?? 0),
      currency: (d.currency === "USD" ? "USD" : "ETB") as "ETB" | "USD",
      reference: d.tx_ref ?? "",
      providerRef: d.reference,
      method: d.method ?? d.payment_method,
    };
  }
  async refund(reference: string, amount: number, reason: string, providerRef?: string | null) {
    // POST /refund/{chapa reference}: Chapa answers "Transaction not found" for our tx_ref (checked against
    // the test API). Chapa then processes the refund in 1-3 business days.
    const r = await this.call<{ status?: string; message?: unknown }>(
      `/refund/${encodeURIComponent(providerRef || reference)}`,
      {
        method: "POST",
        body: JSON.stringify({ amount: String(amount), reason }),
      },
    );
    // A refund only counts when Chapa says so; anything else is an error the admin must see.
    if (r.status !== "success") throw new Error(`Chapa refund not accepted${chapaMessage(r.message)}`);
    return { ok: true };
  }
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent | null {
    const secret = config.CHAPA_WEBHOOK_SECRET;
    if (!secret) return null;
    const sig = header(headers, "x-chapa-signature") ?? header(headers, "chapa-signature");
    if (!sig) return null;
    // Chapa signs the payload with HMAC-SHA256. Accept the raw body; fall back to re-serialized JSON
    // because Chapa's own example signs JSON.stringify(body).
    let body: { tx_ref?: string; status?: string; reference?: string; event?: string };
    try {
      body = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return null;
    }
    const ok = safeEqual(hmac(secret, rawBody), sig) || safeEqual(hmac(secret, JSON.stringify(body)), sig);
    if (!ok || !body.tx_ref) return null;
    return {
      eventId: `chapa:${body.reference ?? body.tx_ref}:${body.status ?? ""}`,
      reference: body.tx_ref,
      status: mapChapaStatus(body.status),
    };
  }
}

// ---------------- Mock (dev and tests) ----------------
// The checkout page lives in the web app (/pay/mock). It calls POST /payments/mock/complete,
// which signs a webhook exactly like a real provider would.
const mockOutcomes = new Map<string, { status: ProviderStatus; amount: number; currency: "ETB" | "USD" }>();
const MOCK_SECRET = () => config.CHAPA_WEBHOOK_SECRET || "mock-webhook-secret";

class MockProvider implements PaymentProvider {
  code = "MOCK" as const;
  async initialize(i: InitInput) {
    mockOutcomes.set(i.reference, { status: "PENDING", amount: i.amount, currency: i.currency });
    return {
      // Like a real checkout, the page sends the payer back to the return address afterwards
      checkoutUrl: `${config.WEB_URL}/pay/mock?ref=${encodeURIComponent(i.reference)}&amount=${i.amount}&currency=${i.currency}&return=${encodeURIComponent(i.returnUrl)}`,
    };
  }
  async verify(reference: string): Promise<VerifyResult> {
    const o = mockOutcomes.get(reference);
    return {
      status: o?.status ?? "PENDING",
      amount: o?.amount ?? 0,
      currency: o?.currency ?? "ETB",
      reference,
      providerRef: `mock-${reference}`,
      method: "telebirr",
    };
  }
  /** Test helper: the next refund call fails with this message (like Chapa refusing it). */
  refundError: string | null = null;
  async refund() {
    const err = this.refundError;
    this.refundError = null;
    if (err) throw new Error(err);
    return { ok: true };
  }
  parseWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): WebhookEvent | null {
    const sig = header(headers, "x-mock-signature");
    if (!sig || !safeEqual(hmac(MOCK_SECRET(), rawBody), sig)) return null;
    const b = JSON.parse(rawBody.toString()) as {
      reference: string;
      status: ProviderStatus;
      eventId: string;
    };
    return { eventId: `mock:${b.eventId}`, reference: b.reference, status: b.status };
  }
  /** Test helpers */
  setOutcome(reference: string, status: ProviderStatus, amount?: number, currency?: "ETB" | "USD") {
    const o = mockOutcomes.get(reference);
    mockOutcomes.set(reference, {
      status,
      amount: amount ?? o?.amount ?? 0,
      currency: currency ?? o?.currency ?? "ETB",
    });
  }
  signedWebhook(reference: string, status: ProviderStatus, eventId: string = crypto.randomUUID()) {
    const body = JSON.stringify({ reference, status, eventId });
    return { body, signature: hmac(MOCK_SECRET(), body) };
  }
}

export const mockPayments = new MockProvider();
const chapa = new ChapaProvider();

export function getPaymentProvider(code?: string): PaymentProvider {
  const c = code ?? (config.PAYMENT_PROVIDER === "chapa" ? "CHAPA" : "MOCK");
  if (c === "CHAPA") return chapa;
  if (c === "MOCK") {
    if (config.NODE_ENV === "production") throw new Error("Mock payments are disabled in production");
    return mockPayments;
  }
  throw new Error(`Payment provider ${c} is not set up`);
}
