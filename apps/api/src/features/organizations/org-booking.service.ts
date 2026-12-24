// Organizations, stage O5: booking an organization and assigning a member.
//
// When a client picks a time, one free member is held for it (the one with the fewest organization sessions
// that day). The hold takes that member's time slot, so the time cannot be sold twice and the member cannot be
// double-booked. Until the owner or a manager confirms it (or the deadline passes), the assignment is
// PROVISIONAL: the member does not see the booking and the client is not told who it is.
import { feeSplit } from "../booking/policy";
import {
  ORG_ASSIGN_BEFORE_MINUTES,
  ORG_ASSIGN_HOURS,
  SLOT_HOLD_MINUTES,
  type OrgBookingDto,
  type OrgBookingInput,
  type OrgCandidateDto,
} from "@healconnect/shared";
import { and, count, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { config } from "../../config";
import { db, type Tx } from "../../db";
import {
  bookings,
  clients,
  familyMembers,
  organizationMembers,
  organizations,
  professionals,
  timeSlots,
  users,
} from "../../db/schema";
import { encryptText } from "../../lib/crypto";
import { AppError, badRequest, conflict, notFound } from "../../lib/errors";
import { cancelJob, enqueue } from "../../lib/queue";
import { getCommissionPercent } from "../../lib/settings";
import { notify, type NotifyEvent, type NotifyVars } from "../notifications/notify";
import { HOLD_WARNING_MINUTES } from "../booking/booking.service";
import { addDays, addisDateOf, isValidSlot } from "../scheduling/slots";
import type { ScheduleData } from "../scheduling/schedule-data";
import { isPublic, orgFees, orgScheduleData } from "./calendar.service";

type Booking = typeof bookings.$inferSelect;
type Org = typeof organizations.$inferSelect;

const ACTIVE = ["HELD", "PENDING_ACCEPT", "CONFIRMED"] as const;

/** Rows a member may see as their own: personal bookings, and organization bookings confirmed to them. */
export const visibleToMember = or(
  isNull(bookings.organizationId),
  eq(bookings.assignmentStatus, "CONFIRMED"),
)!;

function isSlotConflict(err: unknown): boolean {
  const e = (err as { cause?: { code?: string } }).cause ?? (err as { code?: string });
  return e?.code === "23P01" || e?.code === "23505";
}

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Minutes since midnight in Addis Ababa (UTC+3, no daylight saving). */
const addisMinutes = (d: Date) => (((Math.floor(d.getTime() / 60_000) + 180) % 1440) + 1440) % 1440;

/**
 * Can this member take [startsAt, startsAt + duration)? Their organization shift covers it entirely, it is not a
 * day off or a closed day, and they have nothing else at that time. Looser than the client's time grid on
 * purpose: any member who is free can be given the session.
 */
export function memberCovers(
  d: ScheduleData,
  startsAt: Date,
  durationMinutes: number,
  ignoreBookingId?: string,
) {
  const date = addisDateOf(startsAt);
  if (d.timeOff.some((r) => date >= r.startDate && date <= r.endDate)) return false;
  const start = addisMinutes(startsAt);
  const end = start + durationMinutes;
  const wd = new Date(`${date}T12:00:00+03:00`).getUTCDay();
  if (!d.weekly.some((w) => w.weekday === wd && toMin(w.startTime) <= start && end <= toMin(w.endTime)))
    return false;
  const s = startsAt.getTime();
  const e = s + durationMinutes * 60_000;
  return !d.busy.some(
    (b) =>
      (b as { bookingId?: string }).bookingId !== ignoreBookingId &&
      b.startsAt.getTime() < e &&
      s < b.endsAt.getTime(),
  );
}

/** Organization sessions each member has on the Addis day of `startsAt`. */
async function sessionsThatDay(organizationId: string, startsAt: Date): Promise<Map<string, number>> {
  const date = addisDateOf(startsAt);
  const rows = await db
    .select({ professionalId: bookings.professionalId, n: count() })
    .from(bookings)
    .where(
      and(
        eq(bookings.organizationId, organizationId),
        inArray(bookings.status, [...ACTIVE]),
        gte(bookings.startsAt, new Date(`${date}T00:00:00+03:00`)),
        lt(bookings.startsAt, new Date(`${addDays(date, 1)}T00:00:00+03:00`)),
      ),
    )
    .groupBy(bookings.professionalId);
  return new Map(rows.map((r) => [r.professionalId, r.n]));
}

/**
 * Members who can take this time, least busy first. `offered` is true when the time is one the organization's
 * calendar actually shows (so clients cannot invent times).
 */
export async function freeMembers(
  organizationId: string,
  startsAt: Date,
  durationMinutes: number,
  opts: { ignoreBookingId?: string; minNoticeMinutes?: number; now?: Date } = {},
) {
  const date = addisDateOf(startsAt);
  const data = await orgScheduleData(organizationId, date, addDays(date, 1));
  const load = await sessionsThatDay(organizationId, startsAt);
  const free: { professionalId: string; sessionsThatDay: number }[] = [];
  let offered = false;
  for (const [professionalId, d] of data) {
    const busy = opts.ignoreBookingId
      ? d.busy.filter((b) => (b as { bookingId?: string }).bookingId !== opts.ignoreBookingId)
      : d.busy;
    if (
      !offered &&
      isValidSlot(
        { ...d, busy, durationMinutes, now: opts.now, minNoticeMinutes: opts.minNoticeMinutes ?? 0 },
        startsAt,
      )
    )
      offered = true;
    if (memberCovers({ ...d, busy }, startsAt, durationMinutes))
      free.push({ professionalId, sessionsThatDay: load.get(professionalId) ?? 0 });
  }
  free.sort(
    (a, b) => a.sessionsThatDay - b.sessionsThatDay || a.professionalId.localeCompare(b.professionalId),
  );
  return { offered, free };
}

/** Until when the owner or a manager can confirm or move the held member; null means "confirm now". */
export function assignDeadlineFor(startsAt: Date, now = new Date()): Date | null {
  const latest = startsAt.getTime() - ORG_ASSIGN_BEFORE_MINUTES * 60_000;
  if (latest <= now.getTime()) return null;
  return new Date(Math.min(now.getTime() + ORG_ASSIGN_HOURS * 3_600_000, latest));
}

/** The owner and managers. */
export async function orgStaffUserIds(organizationId: string): Promise<string[]> {
  const rows = await db.execute<{ user_id: string }>(
    sql`SELECT user_id FROM organization_staff WHERE organization_id = ${organizationId}`,
  );
  return rows.rows.map((r) => r.user_id);
}
async function tellStaff(organizationId: string, event: NotifyEvent, vars: NotifyVars) {
  for (const id of await orgStaffUserIds(organizationId)) await notify(id, event, vars, "/org/bookings");
}
async function memberUser(professionalId: string) {
  const [p] = await db
    .select({ userId: professionals.userId, fullName: professionals.fullName, title: professionals.title })
    .from(professionals)
    .where(eq(professionals.id, professionalId));
  return p ? { userId: p.userId, name: [p.title, p.fullName].filter(Boolean).join(" ") } : null;
}
async function clientUser(clientId: string) {
  const [c] = await db.select({ userId: clients.userId }).from(clients).where(eq(clients.id, clientId));
  return c?.userId ?? null;
}
async function orgName(organizationId: string) {
  const [o] = await db
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  return o?.name ?? "";
}

// ---------- Client books ----------

export async function createOrgBooking(
  clientId: string,
  slug: string,
  input: OrgBookingInput,
): Promise<Booking> {
  const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug));
  if (!org || !isPublic(org)) throw notFound("We could not find this organization", "ORG_NOT_FOUND");
  const [client] = await db.select().from(clients).where(eq(clients.id, clientId));
  if (!client) throw notFound();
  const fee = (await orgFees(org.id)).find(
    (f) => f.sessionType === input.sessionType && f.durationMinutes === input.durationMinutes,
  );
  if (!fee) throw badRequest("This organization does not offer this session type and length", "NO_FEE");
  if (input.familyMemberId) {
    const [fm] = await db
      .select({ id: familyMembers.id })
      .from(familyMembers)
      .where(and(eq(familyMembers.id, input.familyMemberId), eq(familyMembers.clientId, clientId)));
    if (!fm) throw badRequest("Family member not found", "FAMILY_MEMBER_NOT_FOUND");
  }
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);

  // Pressing Pay again: reuse the client's own unpaid hold for the same choices, release any other one
  const own = await db
    .select()
    .from(bookings)
    .where(
      and(
        eq(bookings.clientId, clientId),
        eq(bookings.organizationId, org.id),
        eq(bookings.status, "HELD"),
        lt(bookings.startsAt, endsAt),
        sql`${bookings.endsAt} > ${startsAt}`,
      ),
    );
  for (const b of own) {
    const stillHeld = !!b.holdExpiresAt && b.holdExpiresAt > new Date();
    const same =
      b.startsAt.getTime() === startsAt.getTime() &&
      b.durationMinutes === input.durationMinutes &&
      b.sessionType === input.sessionType &&
      (b.familyMemberId ?? null) === (input.familyMemberId ?? null);
    if (stillHeld && same) {
      const [u] = await db
        .update(bookings)
        .set({ shareRealName: input.shareRealName, clientNote: encryptText(input.clientNote) })
        .where(and(eq(bookings.id, b.id), eq(bookings.status, "HELD")))
        .returning();
      if (u) return u;
    }
    await releaseHold(b.id);
  }

  const { offered, free } = await freeMembers(org.id, startsAt, input.durationMinutes, {
    minNoticeMinutes: config.BOOKING_MIN_NOTICE_MINUTES,
  });
  if (!offered || free.length === 0)
    throw new AppError(409, "SLOT_UNAVAILABLE", "This time is no longer free. Please choose another time.");
  const commission = await getCommissionPercent();
  const holdExpiresAt = new Date(Date.now() + SLOT_HOLD_MINUTES * 60_000);

  for (const m of free) {
    try {
      const booking = await db.transaction(async (tx) => {
        const [b] = await tx
          .insert(bookings)
          .values({
            clientId,
            professionalId: m.professionalId,
            organizationId: org.id,
            assignmentStatus: "PROVISIONAL",
            familyMemberId: input.familyMemberId ?? null,
            kind: "STANDARD",
            sessionType: input.sessionType,
            durationMinutes: input.durationMinutes,
            startsAt,
            endsAt,
            status: "HELD",
            price: fee.priceEtb,
            currency: "ETB",
            commissionPercent: commission,
            commissionAmount: feeSplit(fee.priceEtb, commission).commission,
            payeeAmount: feeSplit(fee.priceEtb, commission).payee,
            holdExpiresAt,
            shareRealName: input.shareRealName,
            clientNote: encryptText(input.clientNote),
            clientTimezone: client.timezone,
          })
          .returning();
        await tx
          .insert(timeSlots)
          .values({ professionalId: m.professionalId, startsAt, endsAt, bookingId: b!.id });
        return b!;
      });
      await enqueue(
        "expire-hold",
        { bookingId: booking.id },
        { runAt: holdExpiresAt, jobId: `hold-${booking.id}` },
      );
      await enqueue(
        "hold-warning",
        { bookingId: booking.id, holdExpiresAt: holdExpiresAt.toISOString() },
        {
          runAt: new Date(holdExpiresAt.getTime() - HOLD_WARNING_MINUTES * 60_000),
          jobId: `hold-warning-${booking.id}`,
        },
      );
      return booking;
    } catch (err) {
      if (!isSlotConflict(err)) throw err;
      // Someone else took this member at this moment: try the next one
    }
  }
  throw new AppError(409, "SLOT_TAKEN", "Someone just booked this time. Please choose another.");
}

/** The client's own earlier hold is replaced: free the time at once. */
async function releaseHold(bookingId: string) {
  await db.transaction(async (tx) => {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
    if (!b || b.status !== "HELD") return;
    await tx.delete(timeSlots).where(eq(timeSlots.bookingId, b.id));
    await tx
      .update(bookings)
      .set({
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledBy: "CLIENT",
        cancelReason: "Replaced by a new booking",
      })
      .where(eq(bookings.id, b.id));
  });
  await cancelJob(`hold-${bookingId}`);
}

/**
 * Payment arrived after the hold ended and the held member's time was released: hold any member who is still
 * free instead. Returns the member, or null when nobody is (the client is then refunded).
 */
export async function reclaimOrgSlot(tx: Tx, b: Booking): Promise<string | null> {
  const { free } = await freeMembers(b.organizationId!, b.startsAt, b.durationMinutes, {
    ignoreBookingId: b.id,
  });
  const order = [
    ...free.filter((m) => m.professionalId === b.professionalId),
    ...free.filter((m) => m.professionalId !== b.professionalId),
  ];
  for (const m of order) {
    try {
      await tx.transaction(async (sp) => {
        await sp.insert(timeSlots).values({
          professionalId: m.professionalId,
          startsAt: b.startsAt,
          endsAt: b.endsAt,
          bookingId: b.id,
        });
      });
      return m.professionalId;
    } catch (err) {
      if (!isSlotConflict(err)) throw err;
    }
  }
  return null;
}

/** Paid: the booking is CONFIRMED for the client; the member is confirmed now or left for the staff. */
export function orgPaidState(b: Booking, now = new Date()) {
  const deadline = assignDeadlineFor(b.startsAt, now);
  return deadline
    ? { assignmentStatus: "PROVISIONAL" as const, assignDeadline: deadline }
    : { assignmentStatus: "CONFIRMED" as const, assignDeadline: null };
}

/** After payment: tell the client and the staff, and set the deadline job. */
export async function afterOrgPaid(b: Booking) {
  const name = await orgName(b.organizationId!);
  const cu = await clientUser(b.clientId);
  if (cu) await notify(cu, "org_booking_confirmed", { at: b.startsAt, name }, "/bookings");
  if (b.assignmentStatus === "CONFIRMED") {
    await tellAssigned(b, null);
  } else {
    await tellStaff(b.organizationId!, "org_booking_to_assign", { at: b.startsAt });
    await enqueue(
      "assign-deadline",
      { bookingId: b.id },
      { runAt: b.assignDeadline!, jobId: `assign-${b.id}` },
    );
  }
}

/** The member was confirmed: they and the client are told. `previous` is a member taken off the session. */
async function tellAssigned(b: Booking, previous: string | null) {
  const name = await orgName(b.organizationId!);
  const m = await memberUser(b.professionalId);
  if (m) await notify(m.userId, "org_session_assigned", { at: b.startsAt, name }, `/pro/bookings/${b.id}`);
  if (previous && previous !== b.professionalId) {
    const old = await memberUser(previous);
    if (old) await notify(old.userId, "org_session_unassigned", { at: b.startsAt, name }, "/pro/bookings");
  }
  const cu = await clientUser(b.clientId);
  if (cu && m)
    await notify(
      cu,
      previous ? "org_pro_changed" : "org_pro_assigned",
      { at: b.startsAt, name: m.name },
      "/bookings",
    );
}

// ---------- Staff confirm, move, deadline ----------

async function orgBooking(bookingId: string, organizationId: string) {
  const [b] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.organizationId, organizationId)));
  if (!b) throw notFound("Booking not found", "BOOKING_NOT_FOUND");
  return b;
}

/** Changes are allowed on paid, upcoming bookings until an hour before the start. */
export function canChange(b: Pick<Booking, "status" | "startsAt">, now = new Date()) {
  return (
    b.status === "CONFIRMED" && b.startsAt.getTime() - ORG_ASSIGN_BEFORE_MINUTES * 60_000 > now.getTime()
  );
}

export async function confirmAssignment(
  bookingId: string,
  organizationId: string,
  actorUserId: string | null,
) {
  const b = await orgBooking(bookingId, organizationId);
  if (b.status !== "CONFIRMED") throw conflict("This booking cannot be changed", "BOOKING_NOT_CHANGEABLE");
  if (b.assignmentStatus === "CONFIRMED") return b;
  const [u] = await db
    .update(bookings)
    .set({ assignmentStatus: "CONFIRMED", assignDeadline: null, assignedBy: actorUserId })
    .where(and(eq(bookings.id, b.id), eq(bookings.assignmentStatus, "PROVISIONAL")))
    .returning();
  if (!u) throw conflict("This booking changed. Please refresh.", "BOOKING_CHANGED");
  await cancelJob(`assign-${b.id}`);
  await tellAssigned(u, null);
  return u;
}

/** Give the session to another free member. The time slot moves in the same step. */
export async function reassignBooking(
  bookingId: string,
  organizationId: string,
  toProfessionalId: string,
  actorUserId: string,
) {
  const b = await orgBooking(bookingId, organizationId);
  if (!canChange(b)) throw conflict("This booking can no longer be changed", "BOOKING_NOT_CHANGEABLE");
  if (toProfessionalId === b.professionalId) return confirmAssignment(b.id, organizationId, actorUserId);
  const { free } = await freeMembers(organizationId, b.startsAt, b.durationMinutes, {
    ignoreBookingId: b.id,
  });
  if (!free.some((m) => m.professionalId === toProfessionalId))
    throw conflict("This member is not free at that time", "MEMBER_NOT_FREE");
  const wasConfirmed = b.assignmentStatus === "CONFIRMED";
  let u: Booking;
  try {
    u = await db.transaction(async (tx) => {
      await tx
        .update(timeSlots)
        .set({ professionalId: toProfessionalId })
        .where(eq(timeSlots.bookingId, b.id));
      const [row] = await tx
        .update(bookings)
        .set({
          professionalId: toProfessionalId,
          assignmentStatus: "CONFIRMED",
          assignDeadline: null,
          assignedBy: actorUserId,
        })
        .where(and(eq(bookings.id, b.id), eq(bookings.professionalId, b.professionalId)))
        .returning();
      if (!row) throw conflict("This booking changed. Please refresh.", "BOOKING_CHANGED");
      return row;
    });
  } catch (err) {
    if (isSlotConflict(err)) throw conflict("This member is not free at that time", "MEMBER_NOT_FREE");
    throw err;
  }
  await cancelJob(`assign-${b.id}`);
  // The first member only hears about it if they had been told about the session
  await tellAssigned(u, wasConfirmed ? b.professionalId : null);
  return u;
}

/** Job and sweep: nobody acted in time, so the held member is confirmed. */
export async function assignDeadlinePassed(bookingId: string, now = new Date()): Promise<boolean> {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (
    !b ||
    !b.organizationId ||
    b.status !== "CONFIRMED" ||
    b.assignmentStatus !== "PROVISIONAL" ||
    !b.assignDeadline ||
    b.assignDeadline > now
  )
    return false;
  const u = await confirmAssignment(b.id, b.organizationId, null);
  const m = await memberUser(u.professionalId);
  await tellStaff(b.organizationId, "org_booking_auto_confirmed", { at: b.startsAt, name: m?.name ?? "" });
  return true;
}

export async function sweepAssignments(now = new Date()) {
  const due = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.status, "CONFIRMED"),
        eq(bookings.assignmentStatus, "PROVISIONAL"),
        lt(bookings.assignDeadline, now),
      ),
    )
    .limit(200);
  for (const b of due) await assignDeadlinePassed(b.id, now);
}

// ---------- Client moves an organization booking ----------

/** A new time from the organization's calendar, and a new provisional assignment (the same member if free). */
export async function rescheduleOrgBooking(b: Booking, newStart: Date): Promise<Booking> {
  const { offered, free } = await freeMembers(b.organizationId!, newStart, b.durationMinutes, {
    ignoreBookingId: b.id,
    minNoticeMinutes: config.BOOKING_MIN_NOTICE_MINUTES,
  });
  if (!offered || free.length === 0)
    throw new AppError(409, "SLOT_UNAVAILABLE", "This time is no longer free. Please choose another time.");
  const newEnd = new Date(newStart.getTime() + b.durationMinutes * 60_000);
  const order = [
    ...free.filter((m) => m.professionalId === b.professionalId),
    ...free.filter((m) => m.professionalId !== b.professionalId),
  ];
  const state = orgPaidState({ ...b, startsAt: newStart });
  for (const m of order) {
    try {
      const u = await db.transaction(async (tx) => {
        await tx
          .update(timeSlots)
          .set({ professionalId: m.professionalId, startsAt: newStart, endsAt: newEnd })
          .where(eq(timeSlots.bookingId, b.id));
        const [row] = await tx
          .update(bookings)
          .set({
            professionalId: m.professionalId,
            startsAt: newStart,
            endsAt: newEnd,
            rescheduleCount: b.rescheduleCount + 1,
            ...state,
            assignedBy: null,
          })
          .where(eq(bookings.id, b.id))
          .returning();
        return row!;
      });
      await cancelJob(`assign-${b.id}`);
      const name = await orgName(b.organizationId!);
      if (b.assignmentStatus === "CONFIRMED") {
        const old = await memberUser(b.professionalId);
        if (old)
          await notify(old.userId, "org_session_unassigned", { at: b.startsAt, name }, "/pro/bookings");
      }
      const cu = await clientUser(b.clientId);
      if (cu) await notify(cu, "rescheduled", { at: newStart }, "/bookings");
      await tellStaff(b.organizationId!, "org_booking_moved", { at: newStart });
      if (u.assignmentStatus === "CONFIRMED") await tellAssigned(u, null);
      else
        await enqueue(
          "assign-deadline",
          { bookingId: u.id },
          { runAt: u.assignDeadline!, jobId: `assign-${u.id}-${newStart.getTime()}` },
        );
      return u;
    } catch (err) {
      if (!isSlotConflict(err)) throw err;
    }
  }
  throw new AppError(409, "SLOT_TAKEN", "Someone just booked this time. Please choose another.");
}

/** Who to tell when the client cancels an organization booking. */
export async function tellOrgClientCancelled(b: Booking) {
  await tellStaff(b.organizationId!, "org_booking_cancelled", { date: b.startsAt });
  if (b.assignmentStatus === "CONFIRMED") {
    const m = await memberUser(b.professionalId);
    if (m) await notify(m.userId, "cancelled", { date: b.startsAt }, "/pro/bookings");
  }
}

// ---------- What the owner and managers see ----------

export async function orgBookingDtos(rows: Booking[], now = new Date()): Promise<OrgBookingDto[]> {
  if (!rows.length) return [];
  const [pros, langs] = await Promise.all([
    db
      .select({
        id: professionals.id,
        fullName: professionals.fullName,
        title: professionals.title,
        photoUrl: professionals.photoUrl,
      })
      .from(professionals)
      .where(inArray(professionals.id, [...new Set(rows.map((r) => r.professionalId))])),
    db
      .select({ clientId: clients.id, language: users.language })
      .from(clients)
      .innerJoin(users, eq(users.id, clients.userId))
      .where(inArray(clients.id, [...new Set(rows.map((r) => r.clientId))])),
  ]);
  return rows.map((b) => {
    const p = pros.find((x) => x.id === b.professionalId)!;
    return {
      id: b.id,
      status: b.status,
      sessionType: b.sessionType,
      durationMinutes: b.durationMinutes,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      language: langs.find((l) => l.clientId === b.clientId)?.language ?? "en",
      assignment: b.assignmentStatus,
      assignDeadline: b.assignDeadline?.toISOString() ?? null,
      member: { professionalId: p.id, fullName: p.fullName, title: p.title, photoUrl: p.photoUrl },
      canChange: canChange(b, now),
      cancelledBy: b.cancelledBy,
    };
  });
}

export async function candidatesFor(bookingId: string, organizationId: string): Promise<OrgCandidateDto[]> {
  const b = await orgBooking(bookingId, organizationId);
  const { free } = await freeMembers(organizationId, b.startsAt, b.durationMinutes, {
    ignoreBookingId: b.id,
  });
  if (!free.length) return [];
  const pros = await db
    .select({
      id: professionals.id,
      fullName: professionals.fullName,
      title: professionals.title,
      photoUrl: professionals.photoUrl,
    })
    .from(professionals)
    .innerJoin(organizationMembers, eq(organizationMembers.professionalId, professionals.id))
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        inArray(
          professionals.id,
          free.map((m) => m.professionalId),
        ),
      ),
    );
  return free.flatMap((m) => {
    const p = pros.find((x) => x.id === m.professionalId);
    if (!p) return [];
    // The current member's own session is counted in their load; show the others' load as it would be
    return [
      {
        professionalId: p.id,
        fullName: p.fullName,
        title: p.title,
        photoUrl: p.photoUrl,
        current: p.id === b.professionalId,
        sessionsThatDay: m.sessionsThatDay,
      },
    ];
  });
}

export type { Org };
