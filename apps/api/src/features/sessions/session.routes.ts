// Session REST routes: join (LiveKit token), start/end, recording consent, chat history, voice notes, notes, report.
import { chatMessageSchema, sessionNoteSchema } from "@healconnect/shared";
import { eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { sessionMessages, sessions, supportTickets } from "../../db/schema";
import { audit } from "../../lib/audit";
import { badRequest, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { requireAuth } from "../../middleware/auth";
import { getStorage, signedFileUrl } from "../../providers/storage";
import { emitSessionMessage, emitSessionStatus } from "../../realtime";
import { completeBooking } from "../booking/booking.service";
import { storeUpload, uploadSingle } from "../documents/upload";
import {
  addMessage,
  assertCanJoin,
  getNote,
  joinInfo,
  listMessages,
  saveNote,
  sessionContextForUser,
} from "./session.service";

export const sessionRouter = Router();
sessionRouter.use("/sessions", requireAuth);

sessionRouter.get(
  "/sessions/by-booking/:bookingId/join",
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { bookingId: req.params.bookingId });
    res.json(await joinInfo(ctx));
  }),
);

/** Professional starts the session (client leaves the waiting room). */
sessionRouter.post(
  "/sessions/:id/start",
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    if (ctx.role !== "professional") throw notFound();
    assertCanJoin(ctx);
    await db
      .update(sessions)
      .set({ status: "LIVE", startedAt: ctx.session.startedAt ?? new Date() })
      .where(eq(sessions.id, ctx.session.id));
    emitSessionStatus(ctx.session.id, "LIVE");
    res.json({ status: "LIVE" });
  }),
);

sessionRouter.post(
  "/sessions/:id/end",
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    // Either side can leave; the professional ending it closes the session for both.
    if (ctx.role === "professional") {
      await db
        .update(sessions)
        .set({ status: "ENDED", endedAt: new Date() })
        .where(eq(sessions.id, ctx.session.id));
      // A session the client attended is complete now (rating, earnings); one they never joined
      // stays with the end-of-booking job and the no-show rules.
      if (ctx.session.clientJoinedAt) await completeBooking(ctx.booking.id, { endedEarly: true });
      emitSessionStatus(ctx.session.id, "ENDED");
    }
    res.json({ ok: true });
  }),
);

/** No recording unless BOTH sides agree in the call (default off). Recording itself is not enabled in this version. */
sessionRouter.post(
  "/sessions/:id/recording-consent",
  ah(async (req, res) => {
    const { consent } = parse(z.object({ consent: z.boolean() }), req.body);
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    await db
      .update(sessions)
      .set(
        ctx.role === "client"
          ? { recordingConsentClient: consent }
          : { recordingConsentProfessional: consent },
      )
      .where(eq(sessions.id, ctx.session.id));
    res.json({ consent });
  }),
);

sessionRouter.get(
  "/sessions/:id/messages",
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    res.json(await listMessages(ctx, req.user!.id));
  }),
);

/** REST fallback for sending a text (when the socket is down on a weak network). */
sessionRouter.post(
  "/sessions/:id/messages",
  ah(async (req, res) => {
    const { body } = parse(chatMessageSchema, req.body);
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    const m = await addMessage(ctx, req.user!.id, { body });
    await emitSessionMessage(ctx.session.id, m);
    res.status(201).json({ id: m.id });
  }),
);

sessionRouter.post(
  "/sessions/:id/voice",
  uploadSingle,
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    assertCanJoin(ctx);
    const seconds = Math.min(300, Math.max(1, Number(req.body.seconds) || 1));
    const stored = await storeUpload(req.file, `voice/${ctx.session.id}`, [
      "audio/webm",
      "audio/ogg",
      "audio/mp4",
    ]);
    const m = await addMessage(ctx, req.user!.id, {
      voiceKey: `${stored.storageKey}|${stored.mimeType}`,
      voiceSeconds: seconds,
    });
    await emitSessionMessage(ctx.session.id, m);
    res.status(201).json({ id: m.id });
  }),
);

sessionRouter.get(
  "/sessions/:id/voice/:messageId",
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    const [m] = await db.select().from(sessionMessages).where(eq(sessionMessages.id, req.params.messageId!));
    if (!m || m.sessionId !== ctx.session.id || !m.voiceKey) throw notFound();
    const [key, mime] = m.voiceKey.split("|");
    if (!(await getStorage().exists(key!)))
      throw notFound("This voice message is no longer available", "VOICE_GONE");
    res.json({ url: signedFileUrl(key!, "voice-message", mime ?? "audio/webm") });
  }),
);

// Private notes: only the professional who wrote them can read them (FR-20)
sessionRouter.get(
  "/sessions/:id/notes",
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    res.json(await getNote(ctx));
  }),
);
sessionRouter.put(
  "/sessions/:id/notes",
  ah(async (req, res) => {
    const { body } = parse(sessionNoteSchema, req.body);
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    await saveNote(ctx, body);
    res.json({ ok: true });
  }),
);

/** "Report a problem" from the call screen creates a support ticket (no session content is attached). */
sessionRouter.post(
  "/sessions/:id/report",
  ah(async (req, res) => {
    const { reason } = parse(
      z.object({
        reason: z.enum(["audio", "video", "connection", "behavior", "other"]),
        details: z.string().max(500).optional(),
      }),
      req.body,
    );
    const ctx = await sessionContextForUser(req.user!, { sessionId: req.params.id });
    if (!reason) throw badRequest("Choose a reason");
    const [t] = await db
      .insert(supportTickets)
      .values({
        clientId: ctx.role === "client" ? ctx.booking.clientId : null,
        subject: `Session problem: ${reason}`,
        priority: reason === "behavior" ? "HIGH" : "NORMAL",
        channel: "CHAT",
        createdByUserId: req.user!.id,
      })
      .returning();
    await audit(req, "session.problem_reported", "session", ctx.session.id, { reason });
    res.status(201).json({ ticketNumber: t!.number });
  }),
);
