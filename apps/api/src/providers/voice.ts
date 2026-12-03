// Voice / IVR provider for masked phone sessions (FR-18, Prompt 14).
// Real numbers go to the provider only. They are never returned to clients, professionals or logs.
// To add a real provider (e.g. Ethio Telecom, Africa's Talking, Twilio), implement VoiceProvider.
import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config";
import { logger } from "../lib/logger";

export type CallStatus = "ringing" | "in_progress" | "completed" | "no_answer" | "busy" | "failed";

export interface VoiceWebhookEvent {
  providerRef: string;
  status: CallStatus;
  durationSec: number;
}

export interface VoiceProvider {
  name: string;
  /** Call both numbers and connect them. Each side sees only the platform caller ID. */
  bridge(p: { a: string; b: string; maxMinutes: number }): Promise<{ providerRef: string }>;
  /** A temporary number that connects the two sides until it expires. Both sides dial the same number. */
  allocateProxy(p: {
    a: string;
    b: string;
    expiresAt: Date;
  }): Promise<{ proxyNumber: string; providerRef: string }>;
  release(providerRef: string): Promise<void>;
  /** Check the webhook signature over the raw body. */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhook(body: unknown): VoiceWebhookEvent | null;
}

const STATUSES: CallStatus[] = ["ringing", "in_progress", "completed", "no_answer", "busy", "failed"];

export function signVoiceWebhook(rawBody: Buffer | string) {
  return createHmac("sha256", config.VOICE_WEBHOOK_SECRET).update(rawBody).digest("hex");
}

/** Dev provider: keeps calls in memory. Logs never contain phone numbers. */
class MockVoiceProvider implements VoiceProvider {
  name = "mock";
  calls = new Map<
    string,
    {
      a: string;
      b: string;
      kind: "bridge" | "proxy";
      proxyNumber?: string;
      expiresAt?: Date;
      released?: boolean;
    }
  >();
  private seq = 0;

  async bridge(p: { a: string; b: string; maxMinutes: number }) {
    const providerRef = `mockcall-${Date.now()}-${++this.seq}`;
    this.calls.set(providerRef, { a: p.a, b: p.b, kind: "bridge" });
    logger.info({ providerRef, maxMinutes: p.maxMinutes }, "mock voice: bridging call");
    return { providerRef };
  }

  async allocateProxy(p: { a: string; b: string; expiresAt: Date }) {
    const providerRef = `mockproxy-${Date.now()}-${++this.seq}`;
    // Fake Addis landline range used only in dev
    const proxyNumber = `+2511160${String(1000 + (this.seq % 9000)).padStart(4, "0")}`;
    this.calls.set(providerRef, { a: p.a, b: p.b, kind: "proxy", proxyNumber, expiresAt: p.expiresAt });
    logger.info({ providerRef }, "mock voice: proxy number allocated");
    return { proxyNumber, providerRef };
  }

  async release(providerRef: string) {
    const c = this.calls.get(providerRef);
    if (c) c.released = true;
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const sig = headers["x-voice-signature"];
    if (typeof sig !== "string" || !config.VOICE_WEBHOOK_SECRET) return false;
    const expected = Buffer.from(signVoiceWebhook(rawBody));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  parseWebhook(body: unknown): VoiceWebhookEvent | null {
    if (!body || typeof body !== "object") return null;
    const b = body as Record<string, unknown>;
    if (typeof b.providerRef !== "string" || !STATUSES.includes(b.status as CallStatus)) return null;
    const durationSec =
      typeof b.durationSec === "number" && b.durationSec >= 0 ? Math.floor(b.durationSec) : 0;
    return { providerRef: b.providerRef, status: b.status as CallStatus, durationSec };
  }
}

export const mockVoice = new MockVoiceProvider();

export function getVoiceProvider(): VoiceProvider {
  switch (config.VOICE_PROVIDER) {
    case "mock":
    default:
      return mockVoice;
  }
}
