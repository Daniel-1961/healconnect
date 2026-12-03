// Loads what the slot generator needs for one or many professionals, with few queries.
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "../../db";
import { availability, opdSchedules, timeOff, timeSlots } from "../../db/schema";
import type { Busy, DateRange, WeeklyHours } from "./slots";

export interface ScheduleData {
  weekly: WeeklyHours[];
  timeOff: DateRange[];
  busy: Busy[];
}

/**
 * With a facility (FR-23), the professional's weekly hours there are the facility's OPD schedule, if one is set.
 * Busy times and time off still come from the professional, so they are never double booked across places.
 */
export async function loadScheduleData(
  professionalIds: string[],
  fromDate: string,
  toDate: string,
  opts: { facilityId?: string } = {},
): Promise<Map<string, ScheduleData>> {
  const map = new Map<string, ScheduleData>(
    professionalIds.map((id) => [id, { weekly: [], timeOff: [], busy: [] }]),
  );
  if (professionalIds.length === 0) return map;
  const rangeStart = new Date(`${fromDate}T00:00:00+03:00`);
  const rangeEnd = new Date(`${toDate}T23:59:59+03:00`);
  const [weekly, off, busy] = await Promise.all([
    db.select().from(availability).where(inArray(availability.professionalId, professionalIds)),
    db
      .select()
      .from(timeOff)
      .where(
        and(
          inArray(timeOff.professionalId, professionalIds),
          lte(timeOff.startDate, toDate),
          gte(timeOff.endDate, fromDate),
        ),
      ),
    db
      .select()
      .from(timeSlots)
      .where(
        and(
          inArray(timeSlots.professionalId, professionalIds),
          lte(timeSlots.startsAt, rangeEnd),
          gte(timeSlots.endsAt, rangeStart),
        ),
      ),
  ]);
  let hours: WeeklyHours[] & { professionalId: string }[] = weekly;
  if (opts.facilityId) {
    const opd = await db
      .select()
      .from(opdSchedules)
      .where(
        and(
          eq(opdSchedules.facilityId, opts.facilityId),
          inArray(opdSchedules.professionalId, professionalIds),
        ),
      );
    const withOpd = new Set(opd.map((o) => o.professionalId));
    hours = [...weekly.filter((w) => !withOpd.has(w.professionalId)), ...opd];
  }
  for (const w of hours) map.get(w.professionalId)?.weekly.push(w);
  for (const o of off) map.get(o.professionalId)?.timeOff.push(o);
  for (const b of busy) map.get(b.professionalId)?.busy.push(b);
  return map;
}
