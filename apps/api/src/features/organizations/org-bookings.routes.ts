// Organizations, stage O5: clients book an organization; the owner and managers confirm, move or cancel.
// Staff see the session type, length, time, the client's language and who is assigned: never the client.
import { orgBookingSchema, orgCancelSchema, orgReassignSchema } from "@healconnect/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, or } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { bookings } from "../../db/schema";
import { audit } from "../../lib/audit";
import { conflict, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { clientIdOf, requireClient } from "../../middleware/auth";
import { toBookingDtos } from "../booking/booking.dto";
import { cancelBooking } from "../booking/booking.service";
import {
  candidatesFor,
  confirmAssignment,
  createOrgBooking,
  orgBookingDtos,
  reassignBooking,
} from "./org-booking.service";
import { ctx, requireOrgStaff } from "./people.routes";

export const orgBookingsRouter = Router();

// ---------- Client ----------

orgBookingsRouter.post(
  "/organizations/:slug/bookings",
  requireClient,
  ah(async (req, res) => {
    const input = parse(orgBookingSchema, req.body);
    const clientId = clientIdOf(req);
    const b = await createOrgBooking(clientId, req.params.slug!, input);
    const [dto] = await toBookingDtos([b], { kind: "client", clientId });
    res.status(201).json(dto);
  }),
);

// ---------- Owner and managers ----------

/** Upcoming: paid sessions still to happen, those waiting for a member first. Past: everything else. */
orgBookingsRouter.get(
  "/org/bookings",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const { scope } = parse(z.object({ scope: z.enum(["upcoming", "past"]).default("upcoming") }), req.query);
    const { org } = ctx(res);
    const now = new Date();
    const rows =
      scope === "upcoming"
        ? await db
            .select()
            .from(bookings)
            .where(
              and(
                eq(bookings.organizationId, org.id),
                eq(bookings.status, "CONFIRMED"),
                gte(bookings.endsAt, now),
              ),
            )
            .orderBy(desc(eq(bookings.assignmentStatus, "PROVISIONAL")), asc(bookings.startsAt))
            .limit(300)
        : await db
            .select()
            .from(bookings)
            .where(
              and(
                eq(bookings.organizationId, org.id),
                // Holds that were never paid are not the organization's business
                isNotNull(bookings.confirmedAt),
                or(
                  inArray(bookings.status, ["COMPLETED", "CANCELLED", "NO_SHOW", "REFUNDED"]),
                  and(eq(bookings.status, "CONFIRMED"), lt(bookings.endsAt, now)),
                ),
              ),
            )
            .orderBy(desc(bookings.startsAt))
            .limit(100);
    res.json(await orgBookingDtos(rows, now));
  }),
);

async function ownBooking(id: string, organizationId: string) {
  const [b] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, id), eq(bookings.organizationId, organizationId)));
  if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
  return b;
}
const one = async (id: string) => {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
  const [dto] = await orgBookingDtos([b!]);
  return dto;
};

/** Members free at the booking's time, least busy that day first. */
orgBookingsRouter.get(
  "/org/bookings/:id/candidates",
  ...requireOrgStaff,
  ah(async (req, res) => {
    res.json(await candidatesFor(req.params.id!, ctx(res).org.id));
  }),
);

orgBookingsRouter.post(
  "/org/bookings/:id/confirm",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const b = await confirmAssignment(req.params.id!, c.org.id, req.user!.id);
    await audit(req, "org.booking_confirm", "booking", b.id, { professionalId: b.professionalId });
    res.json(await one(b.id));
  }),
);

orgBookingsRouter.post(
  "/org/bookings/:id/reassign",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const { professionalId } = parse(orgReassignSchema, req.body);
    const before = await ownBooking(req.params.id!, c.org.id);
    const b = await reassignBooking(before.id, c.org.id, professionalId, req.user!.id);
    await audit(req, "org.booking_reassign", "booking", b.id, {
      from: before.professionalId,
      to: professionalId,
    });
    res.json(await one(b.id));
  }),
);

/** The organization cancels: a reason is required and the client gets everything back. */
orgBookingsRouter.post(
  "/org/bookings/:id/cancel",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const { reason } = parse(orgCancelSchema, req.body);
    const b = await ownBooking(req.params.id!, c.org.id);
    if (b.status !== "CONFIRMED" || b.startsAt <= new Date())
      throw conflict("This booking can no longer be cancelled", "NOT_CANCELLABLE");
    await cancelBooking(b.id, req.user!.id, "ORGANIZATION", reason);
    await audit(req, "org.booking_cancel", "booking", b.id, { reason });
    res.json(await one(b.id));
  }),
);
