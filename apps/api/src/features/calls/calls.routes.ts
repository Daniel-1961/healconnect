// Call center console API (FR-18, Prompt 14) and masked phone sessions.
// Agents work for callers who may not use the app. Every caller lookup and booking is audited.
import { createBookingSchema, phoneSchema } from "@healconnect/shared";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  bookings,
  callLogs,
  clients,
  paymentTransactions,
  professionals,
  sessions,
  supportAgents,
  supportTickets,
  users,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { AppError, badRequest, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { requireAuth, requireStaff } from "../../middleware/auth";
import { getSmsProvider } from "../../providers/sms";
import { createBooking } from "../booking/booking.service";
import { startBookingPayment } from "../payments/payment.service";
import { sessionContextForUser } from "../sessions/session.service";
import { connectCall, handleVoiceWebhook, phoneStatus, proxyNumber } from "./phone.service";

export const callsRouter = Router();

/** Last 4 digits only, for agents confirming identity on the phone. */
const maskPhone = (p: string | null) => (p ? `•••• ${p.slice(-4)}` : null);

async function clientSummary(clientId: string) {
  const [c] = await db
    .select({
      id: clients.id,
      nickname: clients.nickname,
      isAnonymous: clients.isAnonymous,
      language: users.language,
      phone: users.phone,
      createdAt: clients.createdAt,
    })
    .from(clients)
    .innerJoin(users, eq(users.id, clients.userId))
    .where(eq(clients.id, clientId));
  if (!c) return null;
  const recent = await db
    .select({
      id: bookings.id,
      status: bookings.status,
      sessionType: bookings.sessionType,
      startsAt: bookings.startsAt,
      price: bookings.price,
      currency: bookings.currency,
      professional: professionals.fullName,
    })
    .from(bookings)
    .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
    .where(and(eq(bookings.clientId, c.id), gte(bookings.startsAt, new Date(Date.now() - 90 * 86_400_000))))
    .orderBy(desc(bookings.startsAt))
    .limit(10);
  const tickets = await db
    .select({
      id: supportTickets.id,
      number: supportTickets.number,
      subject: supportTickets.subject,
      status: supportTickets.status,
      isCrisis: supportTickets.isCrisis,
    })
    .from(supportTickets)
    .where(
      and(
        eq(supportTickets.clientId, c.id),
        inArray(supportTickets.status, ["OPEN", "IN_PROGRESS", "WAITING_CLIENT", "ESCALATED"]),
      ),
    );
  return {
    id: c.id,
    nickname: c.nickname,
    isAnonymous: c.isAnonymous,
    language: c.language,
    phoneMasked: maskPhone(c.phone),
    createdAt: c.createdAt.toISOString(),
    bookings: recent.map((b) => ({ ...b, startsAt: b.startsAt.toISOString() })),
    openTickets: tickets,
  };
}

// ---------- Caller lookup and anonymous client creation ----------
callsRouter.get(
  "/agent/callers",
  requireStaff,
  ah(async (req, res) => {
    const { phone } = parse(z.object({ phone: phoneSchema }), req.query);
    const [u] = await db
      .select({ clientId: clients.id })
      .from(users)
      .innerJoin(clients, eq(clients.userId, users.id))
      .where(and(eq(users.phone, phone), eq(users.role, "CLIENT")));
    await audit(req, "caller.lookup", "client", u?.clientId ?? null, { found: !!u });
    res.json({ client: u ? await clientSummary(u.clientId) : null });
  }),
);

callsRouter.post(
  "/agent/clients",
  requireStaff,
  ah(async (req, res) => {
    const input = parse(
      z.object({
        phone: phoneSchema,
        nickname: z.string().trim().min(2).max(40).optional(),
        language: z.enum(["en", "am", "om"]).default("am"),
        // The agent read the privacy notice to the caller and the caller agreed (FR-17)
        consent: z.literal(true, {
          errorMap: () => ({ message: "The caller must agree to the privacy notice" }),
        }),
      }),
      req.body,
    );
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.phone, input.phone));
    if (exists)
      throw new AppError(
        409,
        "PHONE_TAKEN",
        "This phone number already has an account. Search for it instead.",
      );
    const nickname = input.nickname ?? `Caller ${input.phone.slice(-4)}`;
    const clientId = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ role: "CLIENT", phone: input.phone, language: input.language })
        .returning({ id: users.id });
      const [c] = await tx
        .insert(clients)
        .values({
          userId: u!.id,
          nickname,
          isAnonymous: true,
          consentAt: new Date(),
          createdByAgentId: req.user!.agentId ?? null,
        })
        .returning({ id: clients.id });
      return c!.id;
    });
    await audit(req, "caller.create_client", "client", clientId);
    res.status(201).json({ client: await clientSummary(clientId) });
  }),
);

// ---------- Booking for a caller ----------
const agentBookingSchema = createBookingSchema.extend({
  clientId: z.string().uuid(),
  sendPaymentLink: z.boolean().default(true),
});

async function bookingStatus(bookingId: string) {
  const [b] = await db
    .select({
      id: bookings.id,
      status: bookings.status,
      startsAt: bookings.startsAt,
      holdExpiresAt: bookings.holdExpiresAt,
      price: bookings.price,
      currency: bookings.currency,
      sessionType: bookings.sessionType,
      professional: professionals.fullName,
    })
    .from(bookings)
    .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
    .where(eq(bookings.id, bookingId));
  if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
  const [pay] = await db
    .select({ status: paymentTransactions.status })
    .from(paymentTransactions)
    .where(eq(paymentTransactions.bookingId, b.id))
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);
  return {
    ...b,
    startsAt: b.startsAt.toISOString(),
    holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
    paymentStatus: pay?.status ?? null,
  };
}

/** Starts (or reuses) the checkout and texts its link to the client. Returns the link either way. */
async function sendPaymentLink(bookingId: string): Promise<{ checkoutUrl: string }> {
  const [b] = await db
    .select({ clientId: bookings.clientId })
    .from(bookings)
    .where(eq(bookings.id, bookingId));
  if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
  const { checkoutUrl } = await startBookingPayment(b.clientId, bookingId);
  // The caller paid on the earlier link meanwhile: there is nothing to send (the live status shows it)
  if (!checkoutUrl) throw badRequest("This booking is already paid", "ALREADY_PAID");
  const [u] = await db
    .select({ phone: users.phone })
    .from(clients)
    .innerJoin(users, eq(users.id, clients.userId))
    .where(eq(clients.id, b.clientId));
  if (!u?.phone)
    throw new AppError(400, "CLIENT_NO_PHONE", "This client has no phone number", { checkoutUrl });
  // Discreet text (FR-16): no mention of mental health
  await getSmsProvider()
    .send(u.phone, `HealConnect: your appointment is held for 15 minutes. Pay here: ${checkoutUrl}`)
    .catch((err: Error) => {
      // Tell the agent, who can read the link to the client on the phone instead
      throw new AppError(502, "SMS_FAILED", `The payment link SMS was not sent: ${err.message}`, {
        checkoutUrl,
      });
    });
  return { checkoutUrl };
}

callsRouter.post(
  "/agent/bookings",
  requireStaff,
  ah(async (req, res) => {
    const { clientId, sendPaymentLink: send, ...input } = parse(agentBookingSchema, req.body);
    const [c] = await db.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId));
    if (!c) throw notFound("Client not found", "CLIENT_NOT_FOUND");
    const b = await createBooking(clientId, { ...input, createdByAgentId: req.user!.agentId ?? undefined });
    await audit(req, "caller.book", "booking", b.id);
    let linkSent = false;
    let checkoutUrl: string | null = null;
    let linkError: { code: string; message: string } | null = null;
    if (send && b.status === "HELD" && b.price > 0) {
      // ADM-16: the booking exists whatever happens to the SMS. Answer with it so the agent can read the
      // link to the caller or press "resend", instead of an error that strands the held slot.
      try {
        ({ checkoutUrl } = await sendPaymentLink(b.id));
        linkSent = true;
      } catch (err) {
        const e = err instanceof AppError ? err : null;
        const details = e?.details as { checkoutUrl?: string } | undefined;
        checkoutUrl = details?.checkoutUrl ?? null;
        linkError = {
          code: e?.code ?? "PAYMENT_LINK_FAILED",
          message: e?.message ?? "The payment link could not be prepared. Try sending it again.",
        };
      }
    }
    res.status(201).json({ booking: await bookingStatus(b.id), linkSent, checkoutUrl, linkError });
  }),
);

callsRouter.post(
  "/agent/bookings/:id/payment-link",
  requireStaff,
  ah(async (req, res) => {
    const { checkoutUrl } = await sendPaymentLink(req.params.id!);
    await audit(req, "caller.payment_link", "booking", req.params.id!);
    res.json({ linkSent: true, checkoutUrl });
  }),
);

/** Polled by the console every few seconds to show live status. */
callsRouter.get(
  "/agent/bookings/:id",
  requireStaff,
  ah(async (req, res) => res.json(await bookingStatus(req.params.id!))),
);

// ---------- Call logs (no content, no real numbers) ----------
callsRouter.get(
  "/agent/call-logs",
  requireStaff,
  ah(async (_req, res) => {
    const rows = await db
      .select({
        id: callLogs.id,
        direction: callLogs.direction,
        status: callLogs.status,
        durationSec: callLogs.durationSec,
        createdAt: callLogs.createdAt,
        agent: supportAgents.displayName,
        bookingId: bookings.id,
        isProxy: callLogs.proxyNumber,
      })
      .from(callLogs)
      .leftJoin(supportAgents, eq(supportAgents.id, callLogs.agentId))
      .leftJoin(sessions, eq(sessions.id, callLogs.sessionId))
      .leftJoin(bookings, eq(bookings.id, sessions.bookingId))
      .orderBy(desc(callLogs.createdAt))
      .limit(200);
    res.json(rows.map((r) => ({ ...r, isProxy: !!r.isProxy, createdAt: r.createdAt.toISOString() })));
  }),
);

/** Log an inbound or outbound agent call (status and length only). */
callsRouter.post(
  "/agent/call-logs",
  requireStaff,
  ah(async (req, res) => {
    const input = parse(
      z.object({
        direction: z.enum(["INBOUND", "OUTBOUND"]),
        status: z.enum(["answered", "missed", "callback"]),
        durationSec: z.number().int().min(0).max(36_000).default(0),
      }),
      req.body,
    );
    const [row] = await db
      .insert(callLogs)
      .values({ ...input, agentId: req.user!.agentId ?? null })
      .returning({ id: callLogs.id });
    res.status(201).json(row);
  }),
);

callsRouter.get(
  "/agent/agents",
  requireStaff,
  ah(async (_req, res) => {
    res.json(
      await db
        .select({
          id: supportAgents.id,
          displayName: supportAgents.displayName,
          isOnline: supportAgents.isOnline,
        })
        .from(supportAgents)
        .orderBy(supportAgents.displayName),
    );
  }),
);

// ---------- Masked phone session (client and professional) ----------
callsRouter.get(
  "/sessions/by-booking/:bookingId/phone",
  requireAuth,
  ah(async (req, res) =>
    res.json(await phoneStatus(await sessionContextForUser(req.user!, { bookingId: req.params.bookingId! }))),
  ),
);

callsRouter.post(
  "/sessions/by-booking/:bookingId/phone/call",
  requireAuth,
  ah(async (req, res) => {
    const ctx = await sessionContextForUser(req.user!, { bookingId: req.params.bookingId! });
    res.json(await connectCall(ctx.booking, ctx.session.id));
  }),
);

callsRouter.post(
  "/sessions/by-booking/:bookingId/phone/proxy",
  requireAuth,
  ah(async (req, res) =>
    res.json(await proxyNumber(await sessionContextForUser(req.user!, { bookingId: req.params.bookingId! }))),
  ),
);

/** Voice provider webhook: call status and length only. */
callsRouter.post(
  "/voice/webhook",
  ah(async (req, res) => {
    const out = await handleVoiceWebhook(
      req.rawBody ?? Buffer.from(JSON.stringify(req.body)),
      req.headers,
      req.body,
    );
    res.json(out);
  }),
);
