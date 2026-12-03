// Masked phone sessions (FR-18, Prompt 14).
// At session time the system calls both sides and connects them, or gives each side a temporary proxy number.
// Real phone numbers are passed to the voice provider only. Call logs keep status and length, never content.
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "../../db";
import { bookings, callLogs, clients, professionals, sessions, users } from "../../db/schema";
import { AppError, badRequest, forbidden } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { getVoiceProvider, type CallStatus } from "../../providers/voice";
import { joinWindow, type SessionContext } from "../sessions/session.service";

export const MAX_CALLS_PER_SESSION = 5;
const ACTIVE: CallStatus[] = ["ringing", "in_progress"];

export interface PhoneSessionDto {
  proxyNumber: string | null;
  lastCall: { status: string; durationSec: number; createdAt: string } | null;
  callsLeft: number;
}

function assertPhoneWindow(b: typeof bookings.$inferSelect, now = new Date()) {
  if (b.sessionType !== "PHONE") throw badRequest("This is not a phone session", "NOT_PHONE");
  if (b.status !== "CONFIRMED") throw forbidden("This session is not confirmed", "NOT_CONFIRMED");
  const { opensAt, closesAt } = joinWindow(b);
  if (now < opensAt)
    throw new AppError(403, "TOO_EARLY", "You can start 10 minutes before the session.", {
      opensAt: opensAt.toISOString(),
    });
  if (now > closesAt) throw new AppError(403, "SESSION_OVER", "This session has ended.");
  return { closesAt };
}

/** Both real numbers. Internal only: never return these from an endpoint. */
async function numbersFor(b: typeof bookings.$inferSelect) {
  const [c] = await db
    .select({ phone: users.phone })
    .from(clients)
    .innerJoin(users, eq(users.id, clients.userId))
    .where(eq(clients.id, b.clientId));
  const [p] = await db
    .select({ phone: users.phone })
    .from(professionals)
    .innerJoin(users, eq(users.id, professionals.userId))
    .where(eq(professionals.id, b.professionalId));
  if (!c?.phone) throw badRequest("The client has no phone number on file", "CLIENT_NO_PHONE");
  if (!p?.phone) throw badRequest("The professional has no phone number on file", "PRO_NO_PHONE");
  return { a: c.phone, b: p.phone };
}

async function logsFor(sessionId: string) {
  return db
    .select()
    .from(callLogs)
    .where(eq(callLogs.sessionId, sessionId))
    .orderBy(desc(callLogs.createdAt));
}

function toDto(logs: (typeof callLogs.$inferSelect)[]): PhoneSessionDto {
  const proxy = logs.find((l) => l.proxyNumber && l.status === "proxy_active");
  const last = logs.find((l) => !l.proxyNumber);
  const used = logs.filter((l) => !l.proxyNumber).length;
  return {
    proxyNumber: proxy?.proxyNumber ?? null,
    lastCall: last
      ? { status: last.status, durationSec: last.durationSec, createdAt: last.createdAt.toISOString() }
      : null,
    callsLeft: Math.max(0, MAX_CALLS_PER_SESSION - used),
  };
}

export async function phoneStatus(ctx: SessionContext): Promise<PhoneSessionDto> {
  if (ctx.booking.sessionType !== "PHONE") throw badRequest("This is not a phone session", "NOT_PHONE");
  return toDto(await logsFor(ctx.session.id));
}

/** Call both sides now and connect them. Used by the "Call me now" button and the start-time job. */
export async function connectCall(
  booking: typeof bookings.$inferSelect,
  sessionId: string,
  now = new Date(),
): Promise<PhoneSessionDto> {
  assertPhoneWindow(booking, now);
  const logs = await logsFor(sessionId);
  const calls = logs.filter((l) => !l.proxyNumber);
  // One call at a time: a call that is still ringing or live is not started again
  const active = calls.find(
    (l) => ACTIVE.includes(l.status as CallStatus) && now.getTime() - l.createdAt.getTime() < 3 * 60_000,
  );
  if (active) return toDto(logs);
  if (calls.length >= MAX_CALLS_PER_SESSION)
    throw new AppError(
      429,
      "TOO_MANY_CALLS",
      "Too many call attempts for this session. Please use the proxy number or contact support.",
    );
  const nums = await numbersFor(booking);
  const maxMinutes = Math.ceil((booking.endsAt.getTime() - now.getTime()) / 60_000) + 15;
  const { providerRef } = await getVoiceProvider().bridge({ ...nums, maxMinutes });
  await db.insert(callLogs).values({ sessionId, direction: "BRIDGED", providerRef, status: "ringing" });
  await db
    .update(sessions)
    .set({ status: "WAITING" })
    .where(and(eq(sessions.id, sessionId), eq(sessions.status, "SCHEDULED")));
  return toDto(await logsFor(sessionId));
}

/** One temporary number per session, valid until the session window closes. Both sides dial it. */
export async function proxyNumber(ctx: SessionContext, now = new Date()): Promise<PhoneSessionDto> {
  const { closesAt } = assertPhoneWindow(ctx.booking, now);
  const logs = await logsFor(ctx.session.id);
  if (logs.some((l) => l.proxyNumber && l.status === "proxy_active")) return toDto(logs);
  const nums = await numbersFor(ctx.booking);
  const { proxyNumber: num, providerRef } = await getVoiceProvider().allocateProxy({
    ...nums,
    expiresAt: closesAt,
  });
  await db
    .insert(callLogs)
    .values({
      sessionId: ctx.session.id,
      direction: "BRIDGED",
      providerRef,
      proxyNumber: num,
      status: "proxy_active",
    });
  return toDto(await logsFor(ctx.session.id));
}

/** Release proxy numbers after the session. Called when the booking completes or is cancelled. */
export async function releasePhone(bookingId: string) {
  const [s] = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.bookingId, bookingId));
  if (!s) return;
  const proxies = await db
    .select()
    .from(callLogs)
    .where(
      and(eq(callLogs.sessionId, s.id), isNotNull(callLogs.proxyNumber), eq(callLogs.status, "proxy_active")),
    );
  for (const p of proxies) {
    if (p.providerRef)
      await getVoiceProvider()
        .release(p.providerRef)
        .catch((err: Error) => logger.warn({ err: err.message }, "voice release failed"));
    await db.update(callLogs).set({ status: "proxy_released" }).where(eq(callLogs.id, p.id));
  }
}

/** Provider status webhook. Signature checked over the raw body. Only status and length are stored. */
export async function handleVoiceWebhook(
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
  body: unknown,
) {
  const provider = getVoiceProvider();
  if (!provider.verifyWebhook(rawBody, headers))
    throw new AppError(401, "BAD_SIGNATURE", "Invalid signature");
  const ev = provider.parseWebhook(body);
  if (!ev) throw badRequest("Unknown event");
  const [log] = await db.select().from(callLogs).where(eq(callLogs.providerRef, ev.providerRef));
  if (!log) return { ignored: true };
  // Final states do not go back to ringing (webhooks can arrive out of order)
  if (!ACTIVE.includes(log.status as CallStatus) && log.status !== ev.status) return { ignored: true };
  await db
    .update(callLogs)
    .set({ status: ev.status, durationSec: Math.max(log.durationSec, ev.durationSec) })
    .where(eq(callLogs.id, log.id));
  if (ev.status === "in_progress" && log.sessionId) {
    await db
      .update(sessions)
      .set({ status: "LIVE", startedAt: new Date() })
      .where(and(eq(sessions.id, log.sessionId), inArray(sessions.status, ["SCHEDULED", "WAITING"])));
  }
  return { ok: true };
}

/** Job at session start: call both sides automatically. Skips if the booking moved or was cancelled. */
export async function autoBridge(bookingId: string, startsAt: string) {
  const [row] = await db
    .select({ b: bookings, s: sessions })
    .from(bookings)
    .innerJoin(sessions, eq(sessions.bookingId, bookings.id))
    .where(eq(bookings.id, bookingId));
  if (
    !row ||
    row.b.status !== "CONFIRMED" ||
    row.b.sessionType !== "PHONE" ||
    row.b.startsAt.toISOString() !== startsAt
  )
    return;
  try {
    await connectCall(row.b, row.s.id);
  } catch (err) {
    logger.warn({ bookingId, code: (err as AppError).code }, "auto phone bridge skipped");
  }
}
