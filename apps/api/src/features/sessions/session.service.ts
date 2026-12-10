// Telehealth sessions (FR-14, Prompt 9): access rules, LiveKit tokens, chat messages, private notes.
import {
  GRACE_AFTER_END_MINUTES,
  JOIN_EARLY_MINUTES,
  type SessionJoinDto,
  type SessionType,
} from "@healconnect/shared";
import { and, asc, eq } from "drizzle-orm";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { config } from "../../config";
import { db } from "../../db";
import { bookings, clients, professionals, sessionMessages, sessionNotes, sessions } from "../../db/schema";
import { decrypt, encrypt } from "../../lib/crypto";
import { AppError, forbidden, notFound } from "../../lib/errors";
import type { AuthUser } from "../../middleware/auth";

// Shared with the screens, so Join shows exactly when the server allows it
export { GRACE_AFTER_END_MINUTES, JOIN_EARLY_MINUTES };
const ONLINE: SessionType[] = ["VIDEO", "VOICE", "CHAT"];

export interface SessionContext {
  session: typeof sessions.$inferSelect;
  booking: typeof bookings.$inferSelect;
  role: "client" | "professional";
  otherName: string;
  myName: string;
}

/** Only the client and the professional of this booking can open the session. Everyone else: 404 (no leak). */
export async function sessionContextForUser(
  user: AuthUser,
  by: { bookingId?: string; sessionId?: string },
): Promise<SessionContext> {
  const where = by.sessionId ? eq(sessions.id, by.sessionId) : eq(sessions.bookingId, by.bookingId!);
  const [row] = await db
    .select({ session: sessions, booking: bookings, client: clients, pro: professionals })
    .from(sessions)
    .innerJoin(bookings, eq(bookings.id, sessions.bookingId))
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
    .where(where);
  if (!row) throw notFound("Session not found", "SESSION_NOT_FOUND");
  const isClient = !!user.clientId && row.booking.clientId === user.clientId;
  const isPro = !!user.professionalId && row.booking.professionalId === user.professionalId;
  if (!isClient && !isPro) throw notFound("Session not found", "SESSION_NOT_FOUND");
  // Anonymity (FR-16): the professional sees the nickname unless the client shared the real name
  const clientName =
    row.booking.shareRealName && row.client.fullName ? row.client.fullName : row.client.nickname;
  const proName = [row.pro.title, row.pro.fullName].filter(Boolean).join(" ");
  return {
    session: row.session,
    booking: row.booking,
    role: isClient ? "client" : "professional",
    otherName: isClient ? proName : clientName,
    myName: isClient ? clientName : proName,
  };
}

export function joinWindow(b: { startsAt: Date; endsAt: Date }) {
  return {
    opensAt: new Date(b.startsAt.getTime() - JOIN_EARLY_MINUTES * 60_000),
    closesAt: new Date(b.endsAt.getTime() + GRACE_AFTER_END_MINUTES * 60_000),
  };
}

export function assertCanJoin(ctx: SessionContext, now = new Date()) {
  if (ctx.booking.status !== "CONFIRMED") throw forbidden("This session is not confirmed", "NOT_CONFIRMED");
  if (!ONLINE.includes(ctx.booking.sessionType))
    throw forbidden("This session does not happen in the app", "NOT_ONLINE");
  const { opensAt, closesAt } = joinWindow(ctx.booking);
  if (now < opensAt)
    throw new AppError(403, "TOO_EARLY", "You can join 10 minutes before the start.", {
      opensAt: opensAt.toISOString(),
    });
  if (now > closesAt || ctx.session.status === "ENDED")
    throw new AppError(403, "SESSION_OVER", "This session has ended.");
}

/**
 * Short-lived LiveKit token, scoped to ONE room and ONE identity, valid only until the end of the session window.
 * No recording grant is ever given (FR-14: no recording unless both sides agree; recording is off in this version).
 */
export async function liveKitToken(ctx: SessionContext, now = new Date()): Promise<string> {
  const { closesAt } = joinWindow(ctx.booking);
  const ttlSeconds = Math.max(60, Math.floor((closesAt.getTime() - now.getTime()) / 1000));
  const identity = `${ctx.role}:${ctx.role === "client" ? ctx.booking.clientId : ctx.booking.professionalId}`;
  const at = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
    identity,
    name: ctx.myName,
    ttl: ttlSeconds,
  });
  const voiceOnly = ctx.booking.sessionType === "VOICE";
  at.addGrant({
    room: ctx.session.roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canPublishSources: voiceOnly ? [TrackSource.MICROPHONE] : [TrackSource.MICROPHONE, TrackSource.CAMERA],
    roomRecord: false,
    roomAdmin: false,
    roomCreate: false,
  });
  return at.toJwt();
}

export async function joinInfo(ctx: SessionContext): Promise<
  SessionJoinDto & {
    status: string;
    recordingConsent: { client: boolean; professional: boolean };
    clientId?: string;
    canPrescribe?: boolean;
  }
> {
  assertCanJoin(ctx);
  const now = new Date();
  const patch =
    ctx.role === "client"
      ? { clientJoinedAt: ctx.session.clientJoinedAt ?? now }
      : { professionalJoinedAt: ctx.session.professionalJoinedAt ?? now };
  await db
    .update(sessions)
    .set({ ...patch, status: ctx.session.status === "SCHEDULED" ? "WAITING" : ctx.session.status })
    .where(eq(sessions.id, ctx.session.id));
  return {
    sessionId: ctx.session.id,
    type: ctx.booking.sessionType,
    livekitUrl: config.LIVEKIT_URL,
    token: ctx.booking.sessionType === "CHAT" ? "" : await liveKitToken(ctx, now),
    roomName: ctx.session.roomName,
    startsAt: ctx.booking.startsAt.toISOString(),
    endsAt: ctx.booking.endsAt.toISOString(),
    role: ctx.role,
    otherName: ctx.otherName,
    status: ctx.session.status === "SCHEDULED" ? "WAITING" : ctx.session.status,
    recordingConsent: {
      client: ctx.session.recordingConsentClient,
      professional: ctx.session.recordingConsentProfessional,
    },
    ...(ctx.role === "professional"
      ? {
          clientId: ctx.booking.clientId,
          canPrescribe: config.FEATURE_PRESCRIPTIONS && (await isPsychiatrist(ctx.booking.professionalId)),
        }
      : {}),
  };
}

async function isPsychiatrist(professionalId: string) {
  const [p] = await db
    .select({ type: professionals.type })
    .from(professionals)
    .where(eq(professionals.id, professionalId));
  return p?.type === "PSYCHIATRIST";
}

// ---------- Chat (encrypted at rest; only the two participants can read) ----------
export interface ChatMessageDto {
  id: string;
  kind: "TEXT" | "VOICE" | "SYSTEM";
  body: string | null;
  voiceSeconds: number | null;
  mine: boolean;
  readAt: string | null;
  createdAt: string;
}

export async function addMessage(
  ctx: SessionContext,
  userId: string,
  input: { body?: string; voiceKey?: string; voiceSeconds?: number },
) {
  // Chat is open during the session window (and for chat sessions, the same window)
  assertCanJoin(ctx);
  const [m] = await db
    .insert(sessionMessages)
    .values({
      sessionId: ctx.session.id,
      senderUserId: userId,
      kind: input.voiceKey ? "VOICE" : "TEXT",
      bodyEncrypted: input.body ? encrypt(input.body) : null,
      voiceKey: input.voiceKey ?? null,
      voiceSeconds: input.voiceSeconds ?? null,
    })
    .returning();
  return m!;
}

export function toMessageDto(m: typeof sessionMessages.$inferSelect, viewerUserId: string): ChatMessageDto {
  return {
    id: m.id,
    kind: m.kind,
    body: m.bodyEncrypted ? decrypt(m.bodyEncrypted) : null,
    voiceSeconds: m.voiceSeconds,
    mine: m.senderUserId === viewerUserId,
    readAt: m.readAt?.toISOString() ?? null,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function listMessages(ctx: SessionContext, viewerUserId: string) {
  const rows = await db
    .select()
    .from(sessionMessages)
    .where(eq(sessionMessages.sessionId, ctx.session.id))
    .orderBy(asc(sessionMessages.createdAt));
  return rows.map((m) => toMessageDto(m, viewerUserId));
}

export async function markRead(ctx: SessionContext, viewerUserId: string) {
  const rows = await db.select().from(sessionMessages).where(eq(sessionMessages.sessionId, ctx.session.id));
  const unread = rows.filter((m) => m.senderUserId !== viewerUserId && !m.readAt);
  for (const m of unread)
    await db.update(sessionMessages).set({ readAt: new Date() }).where(eq(sessionMessages.id, m.id));
  return unread.map((m) => m.id);
}

// ---------- Private notes (professional only, encrypted) ----------
export async function getNote(ctx: SessionContext) {
  if (ctx.role !== "professional") throw notFound();
  const [n] = await db
    .select()
    .from(sessionNotes)
    .where(
      and(
        eq(sessionNotes.sessionId, ctx.session.id),
        eq(sessionNotes.professionalId, ctx.booking.professionalId),
      ),
    );
  return n
    ? { body: decrypt(n.bodyEncrypted), updatedAt: n.updatedAt.toISOString() }
    : { body: "", updatedAt: null };
}

export async function saveNote(ctx: SessionContext, body: string) {
  if (ctx.role !== "professional") throw notFound();
  const [n] = await db
    .select()
    .from(sessionNotes)
    .where(
      and(
        eq(sessionNotes.sessionId, ctx.session.id),
        eq(sessionNotes.professionalId, ctx.booking.professionalId),
      ),
    );
  if (n)
    await db
      .update(sessionNotes)
      .set({ bodyEncrypted: encrypt(body) })
      .where(eq(sessionNotes.id, n.id));
  else
    await db.insert(sessionNotes).values({
      sessionId: ctx.session.id,
      professionalId: ctx.booking.professionalId,
      bodyEncrypted: encrypt(body),
    });
}
