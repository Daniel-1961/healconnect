// Push notifications. Mobile: Expo push service. Web push: add VAPID keys + web-push library later.
import { logger } from "../lib/logger";

export async function sendExpoPush(tokens: string[], title: string, body: string, data: Record<string, unknown> = {}): Promise<void> {
  if (!tokens.length) return;
  if (process.env.NODE_ENV === "test") return;
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(tokens.map((to) => ({ to, title, body, data, sound: "default" }))),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Expo push ${res.status}`);
}

export async function sendWebPush(_tokens: string[], _title: string, _body: string): Promise<void> {
  // Placeholder: web push needs VAPID keys. In-app notifications cover the web for now.
  logger.debug("web push not configured");
}
