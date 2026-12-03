// Loads what the slot generator needs for one or many professionals, with few queries.
import { and, gte, inArray, lte } from "drizzle-orm";
import { db } from "../../db";
import { availability, timeOff, timeSlots } from "../../db/schema";
import type { Busy, DateRange, WeeklyHours } from "./slots";

export interface ScheduleData {
  weekly: WeeklyHours[];
  timeOff: DateRange[];
  busy: Busy[];
}

export async function loadScheduleData(professionalIds: string[], fromDate: string, toDate: string): Promise<Map<string, ScheduleData>> {
  const map = new Map<string, ScheduleData>(professionalIds.map((id) => [id, { weekly: [], timeOff: [], busy: [] }]));
  if (professionalIds.length === 0) return map;
  const rangeStart = new Date(`${fromDate}T00:00:00+03:00`);
  const rangeEnd = new Date(`${toDate}T23:59:59+03:00`);
  const [weekly, off, busy] = await Promise.all([
    db.select().from(availability).where(inArray(availability.professionalId, professionalIds)),
    db
      .select()
      .from(timeOff)
      .where(and(inArray(timeOff.professionalId, professionalIds), lte(timeOff.startDate, toDate), gte(timeOff.endDate, fromDate))),
    db
      .select()
      .from(timeSlots)
      .where(and(inArray(timeSlots.professionalId, professionalIds), lte(timeSlots.startsAt, rangeEnd), gte(timeSlots.endsAt, rangeStart))),
  ]);
  for (const w of weekly) map.get(w.professionalId)?.weekly.push(w);
  for (const o of off) map.get(o.professionalId)?.timeOff.push(o);
  for (const b of busy) map.get(b.professionalId)?.busy.push(b);
  return map;
}
