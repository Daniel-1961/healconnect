// Organizations, stage O4: the calendar (members' shifts and closed days), prices, going live, and what clients
// see. A time is bookable when at least one active member has a shift covering the whole session, has no other
// booking then (their own clients or any organization's), and is not on time off or closed.
import type { OrgFeeDto, OrgLiveMissing, PublicOrgCardDto } from "@healconnect/shared";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { config } from "../../config";
import { db } from "../../db";
import {
  organizationClosures,
  organizationFees,
  organizationMembers,
  organizationShifts,
  organizationStaff,
  organizations,
  professionals,
  users,
} from "../../db/schema";
import { loadScheduleData, type ScheduleData } from "../scheduling/schedule-data";
import { addDays, addisDateOf, generateSlots, type Slot } from "../scheduling/slots";

type Org = typeof organizations.$inferSelect;

/** Clients can see and (from stage O5) book it: approved, switched on, not paused, and the month is paid. */
export function isPublic(org: Org, now = new Date()): boolean {
  return (
    org.status === "APPROVED" &&
    org.isLive &&
    !org.pausedAt &&
    !!org.paidUntil &&
    org.paidUntil.getTime() > now.getTime()
  );
}

/** Active members whose own profile is approved and switched on: the only ones who can take sessions. */
export async function workingMemberIds(organizationId: string): Promise<string[]> {
  const rows = await db
    .select({ id: professionals.id })
    .from(organizationMembers)
    .innerJoin(professionals, eq(professionals.id, organizationMembers.professionalId))
    .where(
      and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.status, "ACTIVE"),
        eq(professionals.status, "APPROVED"),
        eq(professionals.isActive, true),
      ),
    );
  return rows.map((r) => r.id);
}

/**
 * Each working member's schedule for the organization: the organization's shifts instead of their own hours;
 * their own time off and the organization's closed days; all their bookings as busy times.
 */
export async function orgScheduleData(
  organizationId: string,
  fromDate: string,
  toDate: string,
): Promise<Map<string, ScheduleData>> {
  const ids = await workingMemberIds(organizationId);
  if (ids.length === 0) return new Map();
  const [data, shifts, closures] = await Promise.all([
    loadScheduleData(ids, fromDate, toDate),
    db
      .select()
      .from(organizationShifts)
      .where(
        and(
          eq(organizationShifts.organizationId, organizationId),
          inArray(organizationShifts.professionalId, ids),
        ),
      ),
    db
      .select()
      .from(organizationClosures)
      .where(
        and(
          eq(organizationClosures.organizationId, organizationId),
          lte(organizationClosures.startDate, toDate),
          gte(organizationClosures.endDate, fromDate),
        ),
      ),
  ]);
  for (const d of data.values()) {
    d.weekly = [];
    d.timeOff.push(...closures.map((c) => ({ startDate: c.startDate, endDate: c.endDate })));
  }
  for (const s of shifts) data.get(s.professionalId)?.weekly.push(s);
  // Members without shifts cannot take sessions
  for (const [id, d] of data) if (d.weekly.length === 0) data.delete(id);
  return data;
}

/** Free times across all members, grouped by Addis date (each time once). */
export async function orgSlots(
  organizationId: string,
  fromDate: string,
  days: number,
  durationMinutes: number,
  now = new Date(),
): Promise<{ date: string; slots: Slot[] }[]> {
  const data = await orgScheduleData(organizationId, fromDate, addDays(fromDate, days - 1));
  const byDate = new Map<string, Map<number, Slot>>();
  for (let i = 0; i < days; i++) byDate.set(addDays(fromDate, i), new Map());
  for (const d of data.values()) {
    for (const day of generateSlots({
      ...d,
      durationMinutes,
      fromDate,
      days,
      now,
      minNoticeMinutes: config.BOOKING_MIN_NOTICE_MINUTES,
    }))
      for (const s of day.slots) byDate.get(day.date)!.set(s.startsAt.getTime(), s);
  }
  return [...byDate.entries()].map(([date, m]) => ({
    date,
    slots: [...m.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
  }));
}

export async function orgNextAvailable(organizationId: string, durationMinutes: number, now = new Date()) {
  const days = await orgSlots(organizationId, addisDateOf(now), 14, durationMinutes, now);
  for (const d of days) if (d.slots[0]) return d.slots[0].startsAt;
  return null;
}

/** What still stops the organization from going live. */
export async function liveMissing(org: Org, now = new Date()): Promise<OrgLiveMissing[]> {
  const missing: OrgLiveMissing[] = [];
  if (org.status !== "APPROVED") missing.push("approved");
  if (org.pausedAt) missing.push("paused");
  if (!org.paidUntil || org.paidUntil.getTime() <= now.getTime()) missing.push("subscription");
  const ids = await workingMemberIds(org.id);
  if (ids.length === 0) missing.push("members");
  else {
    const [shift] = await db
      .select({ id: organizationShifts.id })
      .from(organizationShifts)
      .where(
        and(eq(organizationShifts.organizationId, org.id), inArray(organizationShifts.professionalId, ids)),
      )
      .limit(1);
    if (!shift) missing.push("shifts");
  }
  const [fee] = await db
    .select({ id: organizationFees.id })
    .from(organizationFees)
    .where(eq(organizationFees.organizationId, org.id))
    .limit(1);
  if (!fee) missing.push("fees");
  // Owner and managers see bookings and handle money: two-step login for all of them
  const staff = await db
    .select({ twoFactorEnabled: users.twoFactorEnabled })
    .from(organizationStaff)
    .innerJoin(users, eq(users.id, organizationStaff.userId))
    .where(eq(organizationStaff.organizationId, org.id));
  if (staff.some((s) => !s.twoFactorEnabled)) missing.push("ownerTwoStep");
  return missing;
}

export async function orgFees(organizationId: string): Promise<OrgFeeDto[]> {
  const rows = await db
    .select({
      sessionType: organizationFees.sessionType,
      durationMinutes: organizationFees.durationMinutes,
      priceEtb: organizationFees.priceEtb,
    })
    .from(organizationFees)
    .where(eq(organizationFees.organizationId, organizationId))
    .orderBy(asc(organizationFees.priceEtb));
  // Only online types are ever saved (orgFeeSchema)
  return rows as OrgFeeDto[];
}

export async function publicCard(org: Org, now = new Date()): Promise<PublicOrgCardDto> {
  const fees = await orgFees(org.id);
  const shortest = fees.length ? Math.min(...fees.map((f) => f.durationMinutes)) : null;
  const next = shortest ? await orgNextAvailable(org.id, shortest, now) : null;
  return {
    id: org.id,
    slug: org.slug,
    name: org.name,
    description: org.description,
    languages: org.languages,
    sessionTypes: [...new Set(fees.map((f) => f.sessionType))],
    fromPriceEtb: fees.length ? Math.min(...fees.map((f) => f.priceEtb)) : null,
    nextAvailable: next ? next.toISOString() : null,
    ratingAvg: org.ratingAvg,
    ratingCount: org.ratingCount,
  };
}
