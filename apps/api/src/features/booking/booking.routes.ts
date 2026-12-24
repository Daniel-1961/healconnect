// Booking routes for clients and professionals (FR-13, Prompt 7).
import { cancelSchema, createBookingSchema, rescheduleSchema } from "@healconnect/shared";
import { and, asc, desc, eq, gte, inArray, lt, or } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { bookings, professionals } from "../../db/schema";
import { audit } from "../../lib/audit";
import { notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { clientIdOf, professionalIdOf, requireClient, requireProfessional } from "../../middleware/auth";
import { unlockPersonalContact } from "../payments/payment.service";
import { bookingFor, toBookingDtos } from "./booking.dto";
import { visibleToMember } from "../organizations/org-booking.service";
import {
  acceptBooking,
  cancelBooking,
  createBooking,
  followUpEligible,
  markNoShow,
  rescheduleBooking,
} from "./booking.service";

export const bookingRouter = Router();

// ---------- Client ----------
bookingRouter.post(
  "/bookings",
  requireClient,
  ah(async (req, res) => {
    const input = parse(createBookingSchema, req.body);
    const clientId = clientIdOf(req);
    const b = await createBooking(clientId, input);
    const [dto] = await toBookingDtos([b], { kind: "client", clientId });
    res.status(201).json(dto);
  }),
);

bookingRouter.get(
  "/bookings",
  requireClient,
  ah(async (req, res) => {
    const { scope } = parse(z.object({ scope: z.enum(["upcoming", "past"]).default("upcoming") }), req.query);
    const clientId = clientIdOf(req);
    const now = new Date();
    const rows =
      scope === "upcoming"
        ? await db
            .select()
            .from(bookings)
            .where(
              and(
                eq(bookings.clientId, clientId),
                gte(bookings.endsAt, now),
                inArray(bookings.status, ["HELD", "PENDING_ACCEPT", "CONFIRMED"]),
              ),
            )
            .orderBy(asc(bookings.startsAt))
        : await db
            .select()
            .from(bookings)
            .where(
              and(
                eq(bookings.clientId, clientId),
                or(
                  lt(bookings.endsAt, now),
                  inArray(bookings.status, ["COMPLETED", "CANCELLED", "NO_SHOW", "REFUNDED"]),
                ),
              ),
            )
            .orderBy(desc(bookings.startsAt))
            .limit(100);
    // Drop expired holds from "upcoming"
    const visible = rows.filter((b) => !(b.status === "HELD" && b.holdExpiresAt && b.holdExpiresAt < now));
    res.json(await toBookingDtos(visible, { kind: "client", clientId }));
  }),
);

bookingRouter.get(
  "/bookings/:id",
  requireClient,
  ah(async (req, res) => {
    const clientId = clientIdOf(req);
    const b = await bookingFor(req.params.id!, { kind: "client", clientId });
    if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
    const [dto] = await toBookingDtos([b], { kind: "client", clientId });
    res.json(dto);
  }),
);

bookingRouter.post(
  "/bookings/:id/cancel",
  requireClient,
  ah(async (req, res) => {
    const { reason } = parse(cancelSchema, req.body);
    const clientId = clientIdOf(req);
    const b = await bookingFor(req.params.id!, { kind: "client", clientId });
    if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
    const r = await cancelBooking(b.id, req.user!.id, "CLIENT", reason);
    const [dto] = await toBookingDtos([r.booking], { kind: "client", clientId });
    res.json({ booking: dto, refundPercent: r.refundPercent, refundedAmount: r.refundedAmount });
  }),
);

bookingRouter.post(
  "/bookings/:id/reschedule",
  requireClient,
  ah(async (req, res) => {
    const { startsAt } = parse(rescheduleSchema, req.body);
    const clientId = clientIdOf(req);
    const b = await bookingFor(req.params.id!, { kind: "client", clientId });
    if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
    const u = await rescheduleBooking(b.id, new Date(startsAt), "CLIENT");
    const [dto] = await toBookingDtos([u], { kind: "client", clientId });
    res.json(dto);
  }),
);

bookingRouter.post(
  "/bookings/:id/unlock-contact",
  requireClient,
  ah(async (req, res) => {
    const contact = await unlockPersonalContact(req.params.id!, clientIdOf(req));
    await audit(req, "contact.unlocked", "booking", req.params.id);
    res.json(contact);
  }),
);

/** Is a free follow-up available with this professional? (FR-20) */
bookingRouter.get(
  "/follow-up/:professionalId",
  requireClient,
  ah(async (req, res) => {
    const [p] = await db
      .select({ days: professionals.freeFollowUpDays })
      .from(professionals)
      .where(eq(professionals.id, req.params.professionalId!));
    const prev = p ? await followUpEligible(clientIdOf(req), req.params.professionalId!, p.days) : null;
    res.json({
      eligible: !!prev,
      until: prev && p ? new Date(prev.endsAt.getTime() + p.days * 86400_000).toISOString() : null,
      sessionType: prev?.sessionType ?? null,
      durationMinutes: prev?.durationMinutes ?? null,
    });
  }),
);

// ---------- Professional ----------
bookingRouter.get(
  "/pro/bookings",
  requireProfessional,
  ah(async (req, res) => {
    const { scope } = parse(
      z.object({ scope: z.enum(["upcoming", "pending", "past"]).default("upcoming") }),
      req.query,
    );
    const professionalId = professionalIdOf(req);
    const now = new Date();
    const where =
      scope === "pending"
        ? and(eq(bookings.professionalId, professionalId), eq(bookings.status, "PENDING_ACCEPT"))
        : scope === "upcoming"
          ? and(
              eq(bookings.professionalId, professionalId),
              visibleToMember,
              gte(bookings.endsAt, now),
              inArray(bookings.status, ["PENDING_ACCEPT", "CONFIRMED"]),
            )
          : and(
              eq(bookings.professionalId, professionalId),
              visibleToMember,
              inArray(bookings.status, ["COMPLETED", "CANCELLED", "NO_SHOW", "REFUNDED", "CONFIRMED"]),
              lt(bookings.startsAt, now),
            );
    const rows = await db
      .select()
      .from(bookings)
      .where(where)
      .orderBy(scope === "past" ? desc(bookings.startsAt) : asc(bookings.startsAt))
      .limit(200);
    res.json(await toBookingDtos(rows, { kind: "professional", professionalId }));
  }),
);

// One booking, for the professional's booking page: notes, shared documents and prescriptions (PRO-02)
bookingRouter.get(
  "/pro/bookings/:id",
  requireProfessional,
  ah(async (req, res) => {
    const professionalId = professionalIdOf(req);
    const b = await bookingFor(req.params.id!, { kind: "professional", professionalId });
    if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
    const [dto] = await toBookingDtos([b], { kind: "professional", professionalId });
    res.json(dto);
  }),
);

const proAction = (
  fn: (bookingId: string, professionalId: string, userId: string, body: unknown) => Promise<unknown>,
  action: string,
) =>
  ah(async (req, res) => {
    const professionalId = professionalIdOf(req);
    const b = await bookingFor(req.params.id!, { kind: "professional", professionalId });
    if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
    await fn(b.id, professionalId, req.user!.id, req.body);
    await audit(req, `booking.${action}`, "booking", b.id);
    const fresh = await bookingFor(b.id, { kind: "professional", professionalId });
    const [dto] = await toBookingDtos([fresh!], { kind: "professional", professionalId });
    res.json(dto);
  });

bookingRouter.post(
  "/pro/bookings/:id/accept",
  requireProfessional,
  proAction((id, pid) => acceptBooking(id, pid), "accept"),
);
bookingRouter.post(
  "/pro/bookings/:id/decline",
  requireProfessional,
  proAction(
    (id, _pid, uid, body) =>
      cancelBooking(
        id,
        uid,
        "PROFESSIONAL",
        parse(cancelSchema, body ?? {}).reason ?? "Declined by professional",
      ),
    "decline",
  ),
);
bookingRouter.post(
  "/pro/bookings/:id/cancel",
  requireProfessional,
  proAction(
    (id, _pid, uid, body) => cancelBooking(id, uid, "PROFESSIONAL", parse(cancelSchema, body ?? {}).reason),
    "cancel",
  ),
);
bookingRouter.post(
  "/pro/bookings/:id/no-show",
  requireProfessional,
  proAction((id, pid) => markNoShow(id, pid), "no_show"),
);
bookingRouter.post(
  "/pro/bookings/:id/reschedule",
  requireProfessional,
  proAction(
    (id, _pid, _uid, body) =>
      rescheduleBooking(id, new Date(parse(rescheduleSchema, body).startsAt), "PROFESSIONAL"),
    "reschedule",
  ),
);
