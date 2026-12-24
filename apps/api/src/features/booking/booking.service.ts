// Booking lifecycle (FR-13, Prompt 7). Statuses: HELD -> (payment) -> PENDING_ACCEPT | CONFIRMED -> COMPLETED,
// or CANCELLED / NO_SHOW / REFUNDED. Double booking is impossible: a time_slots row with a Postgres EXCLUDE
// constraint is created inside the same transaction as the booking.
import crypto from "node:crypto";
import {
  DISCREET_PAYMENT_DESCRIPTION,
  MANUAL_ACCEPT_HOURS,
  SLOT_HOLD_MINUTES,
  type Role,
} from "@healconnect/shared";
import { and, desc, eq, gt, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { config } from "../../config";
import { db, type Tx } from "../../db";
import {
  bookings,
  clientPackages,
  clients,
  consultationFees,
  consultationPackages,
  discountCodes,
  earningEntries,
  facilityProfessionals,
  familyMembers,
  partnerFacilities,
  paymentTransactions,
  professionals,
  sessions,
  timeSlots,
  transactionLogs,
} from "../../db/schema";
import { encryptText } from "../../lib/crypto";
import { AppError, badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import { cancelJob, enqueue } from "../../lib/queue";
import { getCancellationPolicy, getCommissionPercent } from "../../lib/settings";
import { notify } from "../notifications/notify";
import { sessionCompletedForCarePlan } from "../careplans/careplans.service";
import { loadScheduleData } from "../scheduling/schedule-data";
import { addDays, addisDateOf, isValidSlot } from "../scheduling/slots";
import { type CancelledBy, canReschedule, feeSplit, refundAmount, refundPercent } from "./policy";
import { processRefund, reconcileBookingPayments } from "../payments/payment.service";
import { fullFee, normalizeCode, priceFunding, releaseFunding, reserveFunding } from "../sponsors/funding";
import {
  afterOrgPaid,
  orgPaidState,
  reclaimOrgSlot,
  rescheduleOrgBooking,
  tellOrgClientCancelled,
} from "../organizations/org-booking.service";

export const ACTIVE_STATUSES = ["HELD", "PENDING_ACCEPT", "CONFIRMED"] as const;
export const HOLD_EXPIRED_REASON = "Payment not completed in time";

type Booking = typeof bookings.$inferSelect;

function isSlotConflict(err: unknown): boolean {
  const e = (err as { cause?: { code?: string } }).cause ?? (err as { code?: string });
  return e?.code === "23P01" || e?.code === "23505";
}

async function assertValidSlot(
  professionalId: string,
  startsAt: Date,
  durationMinutes: number,
  ignoreBookingId?: string,
  facilityId?: string,
) {
  const date = addisDateOf(startsAt);
  const data = (await loadScheduleData([professionalId], date, addDays(date, 1), { facilityId })).get(
    professionalId,
  )!;
  const busy = ignoreBookingId
    ? data.busy.filter((b) => (b as { bookingId?: string }).bookingId !== ignoreBookingId)
    : data.busy;
  if (
    !isValidSlot(
      { ...data, busy, durationMinutes, minNoticeMinutes: config.BOOKING_MIN_NOTICE_MINUTES },
      startsAt,
    )
  ) {
    throw new AppError(409, "SLOT_UNAVAILABLE", "This time is no longer free. Please choose another time.");
  }
}

/** Free follow-up: within N days after a COMPLETED paid session with the same professional (FR-20). */
async function followUpEligible(
  clientId: string,
  professionalId: string,
  days: number,
): Promise<Booking | null> {
  if (days <= 0) return null;
  const since = new Date(Date.now() - days * 86400_000);
  const [last] = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.clientId, clientId),
        eq(bookings.professionalId, professionalId),
        eq(bookings.status, "COMPLETED"),
        gte(bookings.endsAt, since),
        sql`${bookings.kind} <> 'FOLLOW_UP'`,
        // Organization sessions are the organization's clients, not the member's (stage O5)
        isNull(bookings.organizationId),
      ),
    )
    .orderBy(desc(bookings.endsAt))
    .limit(1);
  if (!last) return null;
  const [used] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(eq(bookings.followUpOfId, last.id), inArray(bookings.status, [...ACTIVE_STATUSES, "COMPLETED"])),
    );
  return used ? null : last;
}

export interface CreateBookingInput {
  professionalId: string;
  sessionType: Booking["sessionType"];
  durationMinutes: number;
  startsAt: string;
  currency: "ETB" | "USD";
  familyMemberId?: string;
  shareRealName: boolean;
  isFollowUp: boolean;
  secondOpinion?: boolean;
  packageId?: string;
  clientNote?: string;
  createdByAgentId?: string;
  facilityId?: string;
  sponsorshipId?: string; // Prompt 20: approved sponsorship application
  discountCode?: string; // Prompt 20: promo code
}

/** Second opinion needs at least one document shared with this professional (FR-19). */
async function assertSharedDocument(professionalId: string, clientId: string) {
  const shared = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM document_permissions dp JOIN documents d ON d.id = dp.document_id WHERE dp.professional_id = ${professionalId} AND d.owner_client_id = ${clientId} AND dp.revoked_at IS NULL AND d.deleted_at IS NULL`,
  );
  if ((shared.rows[0]?.n ?? 0) === 0)
    throw badRequest(
      "Please share at least one document with this professional first",
      "NO_SHARED_DOCUMENTS",
    );
}

/** True if a hold was made with the same choices as this request (so it can be reused as it is). */
async function sameChoices(b: Booking, input: CreateBookingInput, startsAt: Date): Promise<boolean> {
  if (
    b.startsAt.getTime() !== startsAt.getTime() ||
    b.durationMinutes !== input.durationMinutes ||
    b.sessionType !== input.sessionType ||
    b.currency !== input.currency ||
    (b.facilityId ?? null) !== (input.facilityId ?? null) ||
    (b.familyMemberId ?? null) !== (input.familyMemberId ?? null) ||
    (b.clientPackageId ?? null) !== (input.packageId ?? null) ||
    (b.sponsorshipId ?? null) !== (input.sponsorshipId ?? null) ||
    (b.kind === "FOLLOW_UP") !== !!input.isFollowUp ||
    (b.kind === "SECOND_OPINION" && !b.facilityId) !== (!!input.secondOpinion && !input.facilityId)
  )
    return false;
  if (!input.discountCode) return b.discountCodeId === null;
  if (!b.discountCodeId) return false;
  const [d] = await db
    .select({ id: discountCodes.id })
    .from(discountCodes)
    .where(eq(discountCodes.code, normalizeCode(input.discountCode)));
  return d?.id === b.discountCodeId;
}

/**
 * WEB-01: pressing Pay again (after coming back from the checkout page, or after an error) must not
 * collide with the client's own hold on the same time. For each of the client's holds that overlap:
 * - paid on the checkout page meanwhile: return that booking (the app shows the confirmation);
 * - same choices and still held: reuse it (the payment step then reuses or renews its checkout);
 * - different choices (or the hold ran out): release it, so the new booking can claim the time.
 */
async function resolveOwnHold(
  clientId: string,
  input: CreateBookingInput,
  startsAt: Date,
): Promise<Booking | null> {
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  const held = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.clientId, clientId),
        eq(bookings.professionalId, input.professionalId),
        eq(bookings.status, "HELD"),
        lt(bookings.startsAt, endsAt),
        gt(bookings.endsAt, startsAt),
      ),
    );
  for (const { id } of held) {
    await reconcileBookingPayments(id);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    if (!b) continue;
    const same = await sameChoices(b, input, startsAt);
    if (b.status !== "HELD") {
      if (same && ACTIVE_STATUSES.includes(b.status as (typeof ACTIVE_STATUSES)[number])) return b;
      continue;
    }
    const stillHeld = !!b.holdExpiresAt && b.holdExpiresAt > new Date();
    if (stillHeld && same) {
      // Same time and choices: keep the hold; only the note and name sharing may have changed.
      const [u] = await db
        .update(bookings)
        .set({ shareRealName: input.shareRealName, clientNote: encryptText(input.clientNote) })
        .where(and(eq(bookings.id, b.id), eq(bookings.status, "HELD")))
        .returning();
      if (u) return u;
      continue;
    }
    if (stillHeld)
      await cancelBooking(b.id, null, "CLIENT", "Replaced by a new booking").catch(() => undefined);
    else await expireHold(b.id);
  }
  return null;
}

export async function createBooking(clientId: string, input: CreateBookingInput): Promise<Booking> {
  const startsAt = new Date(input.startsAt);
  const [pro] = await db.select().from(professionals).where(eq(professionals.id, input.professionalId));
  if (!pro || pro.status !== "APPROVED" || !pro.isActive)
    throw notFound("We could not find this professional", "PROFESSIONAL_NOT_FOUND");
  const [client] = await db.select().from(clients).where(eq(clients.id, clientId));
  if (!client) throw forbidden();
  const own = await resolveOwnHold(clientId, input, startsAt);
  if (own) return own;

  if (input.familyMemberId) {
    const [fm] = await db
      .select()
      .from(familyMembers)
      .where(and(eq(familyMembers.id, input.familyMemberId), eq(familyMembers.clientId, clientId)));
    if (!fm) throw badRequest("Family member not found", "FAMILY_MEMBER_NOT_FOUND");
  }

  const [fee] = await db
    .select()
    .from(consultationFees)
    .where(
      and(
        eq(consultationFees.professionalId, pro.id),
        eq(consultationFees.sessionType, input.sessionType),
        eq(consultationFees.durationMinutes, input.durationMinutes),
      ),
    );
  if (!fee) throw badRequest("This professional does not offer this session type and length", "NO_FEE");
  if (input.sessionType === "IN_PERSON" && !pro.clinicAddress && !input.facilityId)
    throw badRequest("In-person sessions are not available", "IN_PERSON_UNAVAILABLE");

  // Price: normal fee, free follow-up (0), or package credit (0)
  let price = input.currency === "USD" ? fee.priceUsd : fee.priceEtb;
  let kind: Booking["kind"] = "STANDARD";
  let followUpOfId: string | null = null;
  let clientPackageId: string | null = null;
  let packageValue = 0;
  let packageCurrency: "ETB" | "USD" | null = null;
  if (input.isFollowUp) {
    const prev = await followUpEligible(clientId, pro.id, pro.freeFollowUpDays);
    if (!prev)
      throw badRequest("A free follow-up is not available for this booking", "FOLLOW_UP_NOT_AVAILABLE");
    price = 0;
    kind = "FOLLOW_UP";
    followUpOfId = prev.id;
  } else if (input.packageId) {
    const [cp] = await db
      .select({ cp: clientPackages, pkg: consultationPackages })
      .from(clientPackages)
      .innerJoin(consultationPackages, eq(consultationPackages.id, clientPackages.packageId))
      .where(and(eq(clientPackages.id, input.packageId), eq(clientPackages.clientId, clientId)));
    if (!cp || !cp.cp.paid || cp.cp.sessionsRemaining <= 0 || cp.pkg.professionalId !== pro.id)
      throw badRequest("No package sessions left", "PACKAGE_EMPTY");
    if (cp.pkg.sessionType !== input.sessionType || cp.pkg.durationMinutes !== input.durationMinutes)
      throw badRequest("This package is for a different session type", "PACKAGE_MISMATCH");
    price = 0;
    kind = "PACKAGE";
    clientPackageId = cp.cp.id;
    // The client paid for the whole package up front: this session carries its part of that payment,
    // so the professional is credited for it like a paid session.
    const prepaid = await packageSessionValue(cp.cp.id, cp.pkg.sessionCount, cp.cp.sessionsRemaining);
    packageValue = prepaid.value;
    packageCurrency = prepaid.currency;
  }
  // CON-06: a missing price (0) never means "free". Free sessions are only follow-ups, packages and sponsorships.
  if (kind === "STANDARD" && price <= 0)
    throw badRequest("This session is not offered in this currency", "PRICE_NOT_SET");

  // Partner facility (FR-23): the professional must work there; rules depend on the facility
  if (input.facilityId) {
    const [f] = await db
      .select()
      .from(partnerFacilities)
      .where(and(eq(partnerFacilities.id, input.facilityId), eq(partnerFacilities.isActive, true)));
    if (!f) throw notFound("We could not find this facility", "FACILITY_NOT_FOUND");
    const [link] = await db
      .select()
      .from(facilityProfessionals)
      .where(
        and(eq(facilityProfessionals.facilityId, f.id), eq(facilityProfessionals.professionalId, pro.id)),
      );
    if (!link) throw badRequest("This professional does not work at this facility", "NOT_AT_FACILITY");
    if (f.isInternational) {
      // International partner hospitals: remote second opinions only, priced in USD, documents required
      if (input.currency !== "USD")
        throw badRequest("International second opinions are paid in USD", "USD_ONLY");
      if (!["VIDEO", "VOICE", "CHAT"].includes(input.sessionType))
        throw badRequest("International second opinions happen online", "ONLINE_ONLY");
      if (kind !== "STANDARD")
        throw badRequest("Free follow-ups and packages do not apply here", "FOLLOW_UP_NOT_ALLOWED_HERE");
      await assertSharedDocument(pro.id, clientId);
      kind = "SECOND_OPINION";
    } else if (
      input.sessionType !== "IN_PERSON" &&
      !(f.offersVideoFollowUp && ["VIDEO", "VOICE"].includes(input.sessionType))
    ) {
      throw badRequest("This facility offers in-person sessions only", "IN_PERSON_ONLY");
    }
  }

  // CON-06: paying in USD means the client lives abroad. Follow-ups, packages and international partner
  // hospitals (always USD) are not new client relationships, so they are not refused here. Sponsored
  // sessions are refused in USD with their own reason (ETB_ONLY).
  if (input.currency === "USD" && !pro.acceptsAbroad && kind === "STANDARD" && !input.sponsorshipId)
    throw badRequest("This professional does not take clients living abroad", "NOT_ACCEPTING_ABROAD");

  if (input.secondOpinion && kind === "STANDARD") {
    await assertSharedDocument(pro.id, clientId);
    kind = "SECOND_OPINION";
  }

  // Sponsored sessions and discount codes (Prompt 20). Only for normal paid bookings, never combined.
  const funding = await priceFunding(clientId, pro.id, input, kind, price);
  price = funding.price;
  if (funding.sponsorshipId) kind = "SPONSORED";

  await assertValidSlot(pro.id, startsAt, input.durationMinutes, undefined, input.facilityId);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
  const commission = await getCommissionPercent();
  const free = price === 0;
  const currency = packageCurrency ?? input.currency; // a package session is in the package's currency
  const split = feeSplit(price + funding.sponsorAmount + funding.discountAmount + packageValue, commission);

  try {
    const booking = await db.transaction(async (tx) => {
      const [b] = await tx
        .insert(bookings)
        .values({
          clientId,
          professionalId: pro.id,
          familyMemberId: input.familyMemberId ?? null,
          kind,
          sessionType: input.sessionType,
          durationMinutes: input.durationMinutes,
          startsAt,
          endsAt,
          status: "HELD",
          price,
          currency,
          commissionPercent: commission,
          packageValue,
          commissionAmount: split.commission,
          payeeAmount: split.payee,
          holdExpiresAt: free ? null : new Date(Date.now() + SLOT_HOLD_MINUTES * 60_000),
          shareRealName: input.shareRealName,
          clientNote: encryptText(input.clientNote), // may hold health details: encrypted at rest
          clientTimezone: client.timezone,
          followUpOfId,
          clientPackageId,
          facilityId: input.facilityId ?? null,
          createdByAgentId: input.createdByAgentId ?? null,
          sponsorshipId: funding.sponsorshipId,
          sponsorAmount: funding.sponsorAmount,
          discountCodeId: funding.discountCodeId,
          discountAmount: funding.discountAmount,
        })
        .returning();
      await reserveFunding(tx, b!);
      // Database-level guard against double booking (EXCLUDE constraint on overlapping ranges)
      await tx.insert(timeSlots).values({ professionalId: pro.id, startsAt, endsAt, bookingId: b!.id });
      if (clientPackageId) {
        const upd = await tx
          .update(clientPackages)
          .set({ sessionsRemaining: sql`${clientPackages.sessionsRemaining} - 1` })
          .where(and(eq(clientPackages.id, clientPackageId), sql`${clientPackages.sessionsRemaining} > 0`))
          .returning();
        if (!upd.length) throw badRequest("No package sessions left", "PACKAGE_EMPTY");
      }
      return b!;
    });

    if (free) {
      // No payment step (FR-20). Record a FREE transaction so contact rules and reports stay consistent.
      const [pay] = await db
        .insert(paymentTransactions)
        .values({
          reference: newReference(),
          clientId,
          bookingId: booking.id,
          amount: 0,
          currency: input.currency,
          status: "SUCCESSFUL",
          providerCode: "FREE",
          verifiedAt: new Date(),
          description: DISCREET_PAYMENT_DESCRIPTION,
        })
        .returning();
      await db
        .insert(transactionLogs)
        .values({ paymentId: pay!.id, event: "free_booking", toStatus: "SUCCESSFUL", source: "SYSTEM" });
      return await onPaymentSuccessful(booking.id, true);
    }
    await enqueue(
      "expire-hold",
      { bookingId: booking.id },
      { runAt: booking.holdExpiresAt!, jobId: `hold-${booking.id}` },
    );
    // CON-08: remind the client shortly before the hold ends, if they have not paid by then
    await enqueue(
      "hold-warning",
      { bookingId: booking.id, holdExpiresAt: booking.holdExpiresAt!.toISOString() },
      {
        runAt: new Date(booking.holdExpiresAt!.getTime() - HOLD_WARNING_MINUTES * 60_000),
        jobId: `hold-warning-${booking.id}`,
      },
    );
    return booking;
  } catch (err) {
    if (isSlotConflict(err))
      throw new AppError(409, "SLOT_TAKEN", "Someone just booked this time. Please choose another.");
    throw err;
  }
}

export function newReference(): string {
  return `HC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
}

async function ensureSession(tx: Tx | typeof db, bookingId: string) {
  await tx
    .insert(sessions)
    .values({ bookingId, roomName: `hc-${bookingId}` })
    .onConflictDoNothing();
}

/**
 * Called once a payment is verified SUCCESSFUL (or for free bookings).
 * Instant booking -> CONFIRMED. Manual accept -> PENDING_ACCEPT with a 12-hour deadline.
 * If the hold expired and the slot was taken meanwhile, the client is refunded in full.
 */
export async function onPaymentSuccessful(bookingId: string, free = false): Promise<Booking> {
  const result = await db.transaction(async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
    if (!b) throw notFound();
    const lateAfterExpiry =
      b.status === "CANCELLED" && b.cancelledBy === null && b.cancelReason === HOLD_EXPIRED_REASON;
    // Sponsor money and code uses were released when the hold ended; do not revive them. Refund instead.
    if (lateAfterExpiry && (b.sponsorAmount > 0 || b.discountCodeId))
      return { booking: b, changed: true, lostSlot: true };
    if (b.status !== "HELD" && !lateAfterExpiry) {
      // Money arrived for a booking that is no longer payable (for example cancelled): refund it in full.
      const refundNeeded = ["CANCELLED", "REFUNDED", "NO_SHOW"].includes(b.status);
      return { booking: b, changed: refundNeeded, lostSlot: refundNeeded };
    }
    // Hold expired and slot released? Try to claim it again.
    const [slot] = await tx.select().from(timeSlots).where(eq(timeSlots.bookingId, b.id));
    let memberId = b.professionalId;
    if (!slot && b.organizationId) {
      // Organization booking: any member who is still free can take it
      const m = await reclaimOrgSlot(tx, b);
      if (!m) {
        const [u] = await tx
          .update(bookings)
          .set({
            status: "REFUNDED",
            cancelledAt: new Date(),
            cancelledBy: null,
            cancelReason: "Paid after the hold ended; time was taken",
          })
          .where(eq(bookings.id, b.id))
          .returning();
        return { booking: u!, changed: true, lostSlot: true };
      }
      memberId = m;
    } else if (!slot) {
      try {
        await tx.transaction(async (sp) => {
          await sp.insert(timeSlots).values({
            professionalId: b.professionalId,
            startsAt: b.startsAt,
            endsAt: b.endsAt,
            bookingId: b.id,
          });
        });
      } catch (err) {
        if (!isSlotConflict(err)) throw err;
        const [u] = await tx
          .update(bookings)
          .set({
            status: "REFUNDED",
            cancelledAt: new Date(),
            cancelledBy: null,
            cancelReason: "Paid after the hold ended; time was taken",
          })
          .where(eq(bookings.id, b.id))
          .returning();
        return { booking: u!, changed: true, lostSlot: true };
      }
    }
    const [pro] = await tx
      .select({ instantBooking: professionals.instantBooking })
      .from(professionals)
      .where(eq(professionals.id, b.professionalId));
    if (b.organizationId) {
      // Paid: confirmed for the client. The member is confirmed now (close to the start) or by the staff.
      const [u] = await tx
        .update(bookings)
        .set({
          status: "CONFIRMED",
          confirmedAt: new Date(),
          professionalId: memberId,
          ...orgPaidState(b),
          holdExpiresAt: null,
          cancelledAt: null,
          cancelReason: null,
        })
        .where(eq(bookings.id, b.id))
        .returning();
      await ensureSession(tx, b.id);
      return { booking: u!, changed: true, lostSlot: false };
    }
    const instant =
      free ||
      b.kind === "FOLLOW_UP" ||
      b.kind === "PACKAGE" ||
      !!b.createdByAgentId ||
      (pro?.instantBooking ?? true);
    const acceptDeadline = instant
      ? null
      : new Date(Math.min(Date.now() + MANUAL_ACCEPT_HOURS * 3_600_000, b.startsAt.getTime() - 30 * 60_000));
    const [u] = await tx
      .update(bookings)
      .set({
        status: instant ? "CONFIRMED" : "PENDING_ACCEPT",
        confirmedAt: instant ? new Date() : null,
        acceptDeadline,
        holdExpiresAt: null,
        cancelledAt: null,
        cancelReason: null,
      })
      .where(eq(bookings.id, b.id))
      .returning();
    await ensureSession(tx, b.id);
    return { booking: u!, changed: true, lostSlot: false };
  });

  const b = result.booking;
  if (result.changed) {
    await cancelJob(`hold-${b.id}`);
    if (result.lostSlot) {
      await refundBookingPayment(b, 100, "Time no longer available", null);
    } else if (b.status === "CONFIRMED" && b.organizationId) {
      await afterOrgPaid(b);
      await scheduleBookingJobs(b);
    } else if (b.status === "CONFIRMED") {
      await afterConfirmed(b);
    } else if (b.status === "PENDING_ACCEPT") {
      const proUser = await proUserId(b.professionalId);
      await notify(proUser, "booking_request", { at: b.startsAt }, `/pro/bookings`);
      await enqueue(
        "accept-deadline",
        { bookingId: b.id },
        { runAt: b.acceptDeadline!, jobId: `accept-${b.id}` },
      );
    }
  }
  return b;
}

async function proUserId(professionalId: string): Promise<string> {
  const [p] = await db
    .select({ userId: professionals.userId })
    .from(professionals)
    .where(eq(professionals.id, professionalId));
  return p!.userId;
}
async function clientUserId(clientId: string): Promise<string> {
  const [c] = await db.select({ userId: clients.userId }).from(clients).where(eq(clients.id, clientId));
  return c!.userId;
}

async function afterConfirmed(b: Booking) {
  await notify(await clientUserId(b.clientId), "booking_confirmed", { at: b.startsAt }, `/bookings`);
  await notify(await proUserId(b.professionalId), "booking_new", { at: b.startsAt }, `/pro/bookings`);
  await scheduleBookingJobs(b);
}

/** Reminders 24h and 1h before, "starting now", and auto-complete after the end (Prompt 10). */
export async function scheduleBookingJobs(b: Booking) {
  const t = b.startsAt.getTime();
  const now = Date.now();
  for (const [kind, at] of [
    ["reminder_24h", t - 24 * 3_600_000],
    ["reminder_1h", t - 3_600_000],
    ["session_starting", t],
  ] as const) {
    if (at > now)
      await enqueue(
        "reminder",
        { bookingId: b.id, kind, startsAt: b.startsAt.toISOString() },
        { runAt: new Date(at), jobId: `${kind}-${b.id}-${t}` },
      );
  }
  // Masked phone sessions: call both sides at the start time (FR-18)
  if (b.sessionType === "PHONE" && t > now)
    await enqueue(
      "phone-bridge",
      { bookingId: b.id, startsAt: b.startsAt.toISOString() },
      { runAt: new Date(t), jobId: `phone-${b.id}-${t}` },
    );
  await enqueue(
    "complete-booking",
    { bookingId: b.id },
    { runAt: new Date(b.endsAt.getTime() + 15 * 60_000), jobId: `complete-${b.id}-${t}` },
  );
}

/** Job: release an unpaid hold after 15 minutes. */
/** Minutes before the hold ends that the client is reminded to pay (CON-08). */
export const HOLD_WARNING_MINUTES = 5;

/** Job: the hold ends soon and the booking is still unpaid. In-app and push only (see notify.ts). */
export async function warnHoldExpiring(bookingId: string, holdExpiresAt: string) {
  const [b] = await db
    .select({ status: bookings.status, holdExpiresAt: bookings.holdExpiresAt, clientId: bookings.clientId })
    .from(bookings)
    .where(eq(bookings.id, bookingId));
  // Paid, cancelled or re-held since: nothing to warn about
  if (!b || b.status !== "HELD" || b.holdExpiresAt?.toISOString() !== holdExpiresAt) return;
  const [c] = await db.select({ userId: clients.userId }).from(clients).where(eq(clients.id, b.clientId));
  if (c) await notify(c.userId, "hold_expiring", {}, "/bookings");
}

export async function expireHold(bookingId: string): Promise<boolean> {
  // The client may have paid at the last minute while the webhook is late or lost: ask the provider
  // before releasing, so a paid booking is confirmed instead of cancelled.
  const [held] = await db
    .select({ status: bookings.status, holdExpiresAt: bookings.holdExpiresAt })
    .from(bookings)
    .where(eq(bookings.id, bookingId));
  if (held?.status === "HELD" && held.holdExpiresAt && held.holdExpiresAt <= new Date())
    await reconcileBookingPayments(bookingId);
  const released = await db.transaction(async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
    if (!b || b.status !== "HELD" || !b.holdExpiresAt || b.holdExpiresAt > new Date()) return false;
    await tx.delete(timeSlots).where(eq(timeSlots.bookingId, b.id));
    await tx
      .update(bookings)
      .set({
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledBy: null,
        cancelReason: HOLD_EXPIRED_REASON,
      })
      .where(eq(bookings.id, b.id));
    await releaseFunding(tx, b);
    await tx
      .update(paymentTransactions)
      .set({ status: "EXPIRED" })
      .where(and(eq(paymentTransactions.bookingId, b.id), eq(paymentTransactions.status, "PENDING")));
    return true;
  });
  return released;
}

/** Job: manual-accept bookings that were not accepted in time are refunded in full (Prompt 7). */
export async function acceptDeadlinePassed(bookingId: string): Promise<boolean> {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b || b.status !== "PENDING_ACCEPT" || !b.acceptDeadline || b.acceptDeadline > new Date()) return false;
  await cancelBooking(b.id, null, "SYSTEM", "Not confirmed by the professional in time");
  return true;
}

/**
 * Mark a finished session completed and credit the professional (Prompt 8 earnings).
 * Runs as a job at the booked end time, or at once when the professional ends a session the client
 * attended (`endedEarly`), so the client can rate it right away.
 */
export async function completeBooking(
  bookingId: string,
  opts: { endedEarly?: boolean } = {},
): Promise<boolean> {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b || b.status !== "CONFIRMED" || (!opts.endedEarly && b.endsAt > new Date())) return false;
  await db.transaction(async (tx) => {
    await tx
      .update(bookings)
      .set({ status: "COMPLETED", completedAt: new Date() })
      .where(and(eq(bookings.id, b.id), eq(bookings.status, "CONFIRMED")));
    await tx
      .delete(timeSlots)
      .where(eq(timeSlots.bookingId, b.id))
      .catch(() => undefined);
    await tx
      .update(sessions)
      .set({ status: "ENDED", endedAt: sql`coalesce(${sessions.endedAt}, now())` })
      .where(eq(sessions.bookingId, b.id));
    if (fullFee(b) > 0)
      await tx.insert(earningEntries).values(sessionEarning(b, "Session earning")).onConflictDoNothing();
  });
  // A session in an active care plan counts as that plan's next session step. The old "free follow-up"
  // notification is no longer sent: the professional's care plan tells the client what comes next.
  await sessionCompletedForCarePlan(b);
  return true;
}

async function refundBookingPayment(b: Booking, percent: number, reason: string, requestedBy: string | null) {
  const [pay] = await db
    .select()
    .from(paymentTransactions)
    .where(and(eq(paymentTransactions.bookingId, b.id), eq(paymentTransactions.status, "SUCCESSFUL")))
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);
  if (!pay || pay.amount === 0 || percent === 0) return 0;
  const amount = refundAmount(pay.amount, percent);
  await processRefund(pay.id, amount, reason, { automatic: true, bookingId: b.id, requestedBy });
  return amount;
}

/** Cancel by client, professional (decline/cancel), system or admin. Releases the slot and refunds per policy. */
export async function cancelBooking(
  bookingId: string,
  actorUserId: string | null,
  by: CancelledBy,
  reason?: string,
) {
  const policy = await getCancellationPolicy();
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b) throw notFound();
  if (!ACTIVE_STATUSES.includes(b.status as (typeof ACTIVE_STATUSES)[number]))
    throw badRequest("This booking can no longer be cancelled", "NOT_CANCELLABLE");
  if (by === "CLIENT" && b.startsAt <= new Date())
    throw badRequest("This session has already started", "NOT_CANCELLABLE");
  // The organization cancels its own bookings; the member cannot (stage O5)
  if (by === "PROFESSIONAL" && b.organizationId)
    throw forbidden("Ask the organization to cancel this session", "ORG_BOOKING");

  const percent = b.status === "HELD" ? 0 : refundPercent(b.startsAt, new Date(), by, policy);
  const fullRefundStatus = by !== "CLIENT" && b.status !== "HELD" && b.price > 0;
  const roleMap: Record<CancelledBy, Role | null> = {
    CLIENT: "CLIENT",
    PROFESSIONAL: "PROFESSIONAL",
    ADMIN: "ADMIN",
    SYSTEM: null,
    ORGANIZATION: "ORG_MANAGER",
  };
  const updated = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(bookings).where(eq(bookings.id, b.id)).for("update");
    if (!cur || !ACTIVE_STATUSES.includes(cur.status as (typeof ACTIVE_STATUSES)[number]))
      throw badRequest("This booking can no longer be cancelled", "NOT_CANCELLABLE");
    await tx.delete(timeSlots).where(eq(timeSlots.bookingId, b.id));
    if (cur.clientPackageId)
      await tx
        .update(clientPackages)
        .set({ sessionsRemaining: sql`${clientPackages.sessionsRemaining} + 1` })
        .where(eq(clientPackages.id, cur.clientPackageId));
    await releaseFunding(tx, cur);
    await tx
      .update(paymentTransactions)
      .set({ status: "CANCELLED" })
      .where(and(eq(paymentTransactions.bookingId, b.id), eq(paymentTransactions.status, "PENDING")));
    const [u] = await tx
      .update(bookings)
      .set({
        status: fullRefundStatus ? "REFUNDED" : "CANCELLED",
        cancelledAt: new Date(),
        cancelledBy: roleMap[by],
        cancelReason: reason ?? null,
        holdExpiresAt: null,
      })
      .where(eq(bookings.id, b.id))
      .returning();
    return u!;
  });
  await cancelJob(`hold-${b.id}`);
  await cancelJob(`accept-${b.id}`);
  await cancelJob(`assign-${b.id}`);
  const refunded =
    b.status === "HELD"
      ? 0
      : await refundBookingPayment(b, percent, reason ?? "Booking cancelled", actorUserId);

  if (b.status !== "HELD") {
    const clientUser = await clientUserId(b.clientId);
    if (by === "PROFESSIONAL" || by === "SYSTEM")
      await notify(
        clientUser,
        b.status === "PENDING_ACCEPT" ? "declined" : "cancelled",
        { date: b.startsAt },
        `/bookings`,
      );
    else if (by === "CLIENT" && b.organizationId) await tellOrgClientCancelled(b);
    else if (by === "CLIENT")
      await notify(await proUserId(b.professionalId), "cancelled", { date: b.startsAt }, `/pro/bookings`);
    else {
      await notify(clientUser, "cancelled", { date: b.startsAt }, `/bookings`);
      // Cancelled by the organization: a member who had been told about it is told too
      if (b.organizationId && b.assignmentStatus === "CONFIRMED")
        await notify(await proUserId(b.professionalId), "cancelled", { date: b.startsAt }, `/pro/bookings`);
    }
  }
  return { booking: updated, refundPercent: percent, refundedAmount: refunded };
}

export async function rescheduleBooking(
  bookingId: string,
  newStart: Date,
  by: "CLIENT" | "PROFESSIONAL" | "ADMIN",
) {
  const policy = await getCancellationPolicy();
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b) throw notFound();
  if (!["CONFIRMED", "PENDING_ACCEPT"].includes(b.status))
    throw badRequest("Only confirmed bookings can be moved", "NOT_RESCHEDULABLE");
  if (by === "CLIENT" && !canReschedule(b.startsAt, new Date(), b.rescheduleCount, policy)) {
    throw badRequest("You can change the time up to 24 hours before, at most twice", "NOT_RESCHEDULABLE");
  }
  if (b.organizationId) {
    if (by === "PROFESSIONAL") throw forbidden("Ask the organization to move this session", "ORG_BOOKING");
    const u = await rescheduleOrgBooking(b, newStart);
    await scheduleBookingJobs(u);
    return u;
  }
  await assertValidSlot(b.professionalId, newStart, b.durationMinutes, b.id, b.facilityId ?? undefined);
  const newEnd = new Date(newStart.getTime() + b.durationMinutes * 60_000);
  try {
    const updated = await db.transaction(async (tx) => {
      await tx
        .update(timeSlots)
        .set({ startsAt: newStart, endsAt: newEnd })
        .where(eq(timeSlots.bookingId, b.id));
      const [u] = await tx
        .update(bookings)
        .set({
          startsAt: newStart,
          endsAt: newEnd,
          rescheduleCount: by === "CLIENT" ? b.rescheduleCount + 1 : b.rescheduleCount,
        })
        .where(eq(bookings.id, b.id))
        .returning();
      return u!;
    });
    await notify(await clientUserId(b.clientId), "rescheduled", { at: newStart }, `/bookings`);
    await notify(await proUserId(b.professionalId), "rescheduled", { at: newStart }, `/pro/bookings`);
    if (updated.status === "CONFIRMED") await scheduleBookingJobs(updated);
    return updated;
  } catch (err) {
    if (isSlotConflict(err))
      throw new AppError(409, "SLOT_TAKEN", "Someone just booked this time. Please choose another.");
    throw err;
  }
}

export async function acceptBooking(bookingId: string, professionalId: string) {
  const [b] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.professionalId, professionalId)));
  if (!b) throw notFound();
  if (b.status !== "PENDING_ACCEPT") throw conflict("This booking is not waiting for you", "NOT_PENDING");
  const [u] = await db
    .update(bookings)
    .set({ status: "CONFIRMED", confirmedAt: new Date(), acceptDeadline: null })
    .where(and(eq(bookings.id, b.id), eq(bookings.status, "PENDING_ACCEPT")))
    .returning();
  if (!u) throw conflict("This booking changed. Please refresh.", "BOOKING_CHANGED");
  await cancelJob(`accept-${b.id}`);
  await afterConfirmed(u);
  return u;
}

export async function markNoShow(bookingId: string, professionalId: string) {
  const [b] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.professionalId, professionalId)));
  if (!b) throw notFound();
  if (b.status !== "CONFIRMED" || b.startsAt.getTime() + 10 * 60_000 > Date.now()) {
    throw badRequest("You can mark a missed session 10 minutes after the start time", "TOO_EARLY");
  }
  await db.transaction(async (tx) => {
    await tx.update(bookings).set({ status: "NO_SHOW" }).where(eq(bookings.id, b.id));
    await tx.delete(timeSlots).where(eq(timeSlots.bookingId, b.id));
    // Client missed a paid session: the professional is still paid (no refund under the policy).
    if (fullFee(b) > 0)
      await tx.insert(earningEntries).values(sessionEarning(b, "Missed session")).onConflictDoNothing();
  });
}

/**
 * The ledger line for a finished (or missed) paid session: the fee minus the platform commission. An organization
 * session is paid to the organization (stage O6); the member who gave it earns nothing on HealConnect.
 */
function sessionEarning(b: Booking, description: string) {
  const gross = fullFee(b);
  const { commission, payee } = feeSplit(gross, b.commissionPercent);
  return {
    professionalId: b.organizationId ? null : b.professionalId,
    organizationId: b.organizationId ?? null,
    bookingId: b.id,
    type: "SESSION_EARNING" as const,
    amount: payee,
    grossAmount: gross,
    commissionAmount: commission,
    currency: b.currency,
    description,
  };
}

/**
 * One session's part of a paid package. The price is shared evenly; the last session also takes what the
 * division leaves (1,000 for 3 sessions: 333 + 333 + 334), so the sessions add up to what the client paid.
 */
async function packageSessionValue(clientPackageId: string, sessionCount: number, sessionsRemaining: number) {
  const [pay] = await db
    .select({
      amount: paymentTransactions.amount,
      refunded: paymentTransactions.refundedAmount,
      currency: paymentTransactions.currency,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.clientPackageId, clientPackageId),
        inArray(paymentTransactions.status, ["SUCCESSFUL", "PARTIALLY_REFUNDED"]),
      ),
    )
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(1);
  if (!pay || sessionCount <= 0) return { value: 0, currency: null };
  const paid = Math.max(0, pay.amount - pay.refunded);
  const each = Math.floor(paid / sessionCount);
  const value = sessionsRemaining <= 1 ? paid - each * (sessionCount - 1) : each;
  return { value: Math.max(0, value), currency: pay.currency };
}

/** Safety net run every 30 seconds by the worker. */
export async function sweep(now = new Date()) {
  const expired = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.status, "HELD"), lt(bookings.holdExpiresAt, now)))
    .limit(200);
  for (const b of expired) await expireHold(b.id);
  const late = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.status, "PENDING_ACCEPT"), lt(bookings.acceptDeadline, now)))
    .limit(200);
  for (const b of late) await acceptDeadlinePassed(b.id);
  const done = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.status, "CONFIRMED"), lt(bookings.endsAt, new Date(now.getTime() - 15 * 60_000))))
    .limit(200);
  for (const b of done) await completeBooking(b.id);
}

export { followUpEligible };
