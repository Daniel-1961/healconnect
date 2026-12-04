// Error tracking with Sentry (Prompt 25). Off unless SENTRY_DSN is set.
// Health and payment data never leave the server: bodies, cookies, auth headers, query strings and
// sensitive fields are removed before an event is sent.
import * as Sentry from "@sentry/node";
import { config } from "../config";

const SENSITIVE =
  /pass|token|secret|code|totp|note|body|reason|text|message|phone|email|name|card|account|items|diagnos|prescri|answer/i;

/** Remove sensitive values from any nested object (keys matching SENSITIVE become "[scrubbed]"). */
export function scrub<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>))
    out[k] = SENSITIVE.test(k) ? "[scrubbed]" : scrub(v, depth + 1);
  return out as T;
}

export function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent | null {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.query_string;
    if (event.request.headers) {
      const { "user-agent": ua, "content-type": ct } = event.request.headers;
      event.request.headers = { ...(ua ? { "user-agent": ua } : {}), ...(ct ? { "content-type": ct } : {}) };
    }
    // Ids in URLs are fine; strip anything after "?"
    if (event.request.url) event.request.url = event.request.url.split("?")[0];
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined; // no email, IP or name
  if (event.extra) event.extra = scrub(event.extra);
  if (event.contexts) event.contexts = scrub(event.contexts);
  if (event.breadcrumbs)
    event.breadcrumbs = event.breadcrumbs.map((b) => ({
      ...b,
      data: b.data ? scrub(b.data) : undefined,
      message: b.category === "console" ? "[console]" : b.message,
    }));
  return event;
}

export function initSentry() {
  if (!config.SENTRY_DSN) return;
  Sentry.init({
    dsn: config.SENTRY_DSN,
    environment: config.SENTRY_ENVIRONMENT,
    release: process.env.GIT_SHA,
    tracesSampleRate: 0.05,
    beforeSend: scrubEvent,
    beforeBreadcrumb: (b) =>
      b.category === "http"
        ? { ...b, data: b.data ? { method: b.data.method, status_code: b.data.status_code } : undefined }
        : b,
  });
}

export function captureError(err: unknown, tags: Record<string, string> = {}) {
  if (config.SENTRY_DSN) Sentry.captureException(err, { tags });
}
