// Free time slot generation (FR-13, Prompt 7). Pure functions, no database: easy to test.
// All working hours are Africa/Addis_Ababa local time. Addis is UTC+3 all year (no daylight saving),
// so local <-> UTC is a fixed offset.

export const ADDIS_OFFSET_MINUTES = 180;
export const MIN_NOTICE_MINUTES = 120; // a client can book at least 2 hours ahead

export interface WeeklyHours {
  weekday: number; // 0 = Sunday
  startTime: string; // "09:00"
  endTime: string; // "17:00"
}
export interface DateRange {
  startDate: string; // YYYY-MM-DD inclusive (Addis)
  endDate: string;
}
export interface Busy {
  startsAt: Date;
  endsAt: Date;
}
export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Addis calendar date (YYYY-MM-DD) for an instant. */
export function addisDateOf(d: Date): string {
  return new Date(d.getTime() + ADDIS_OFFSET_MINUTES * 60_000).toISOString().slice(0, 10);
}

/** Instant for an Addis date + minutes since local midnight. */
export function addisInstant(date: string, minutes: number): Date {
  const [y, mo, da] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, mo! - 1, da!, 0, minutes) - ADDIS_OFFSET_MINUTES * 60_000);
}

export function addDays(date: string, n: number): string {
  const [y, mo, da] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, mo! - 1, da! + n)).toISOString().slice(0, 10);
}

export function weekdayOf(date: string): number {
  const [y, mo, da] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, mo! - 1, da!)).getUTCDay();
}

/** Step between slot starts: 30-minute sessions every 30 minutes; longer ones every hour (leaves a 10-minute break). */
export function stepFor(durationMinutes: number): number {
  return durationMinutes <= 30 ? 30 : Math.ceil((durationMinutes + 10) / 30) * 30;
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

export interface SlotInput {
  weekly: WeeklyHours[];
  timeOff: DateRange[];
  busy: Busy[];
  durationMinutes: number;
  fromDate: string; // Addis date
  days: number;
  now?: Date;
  minNoticeMinutes?: number;
}

/** Free slots grouped by Addis date. Days with no slots are included (empty) so the UI can show them. */
export function generateSlots(input: SlotInput): { date: string; slots: Slot[] }[] {
  const now = input.now ?? new Date();
  const earliest = now.getTime() + (input.minNoticeMinutes ?? MIN_NOTICE_MINUTES) * 60_000;
  const step = stepFor(input.durationMinutes);
  const busy = input.busy.map((b) => [b.startsAt.getTime(), b.endsAt.getTime()] as const);
  const out: { date: string; slots: Slot[] }[] = [];

  for (let i = 0; i < input.days; i++) {
    const date = addDays(input.fromDate, i);
    const slots: Slot[] = [];
    const isOff = input.timeOff.some((r) => date >= r.startDate && date <= r.endDate);
    if (!isOff) {
      const wd = weekdayOf(date);
      const blocks = input.weekly.filter((w) => w.weekday === wd).sort((a, b) => toMinutes(a.startTime) - toMinutes(b.startTime));
      for (const block of blocks) {
        const blockEnd = toMinutes(block.endTime);
        for (let m = toMinutes(block.startTime); m + input.durationMinutes <= blockEnd; m += step) {
          const start = addisInstant(date, m);
          const end = new Date(start.getTime() + input.durationMinutes * 60_000);
          if (start.getTime() < earliest) continue;
          if (busy.some(([bs, be]) => overlaps(start.getTime(), end.getTime(), bs, be))) continue;
          if (slots.some((s) => s.startsAt.getTime() === start.getTime())) continue; // overlapping blocks
          slots.push({ startsAt: start, endsAt: end });
        }
      }
    }
    out.push({ date, slots });
  }
  return out;
}

/** First free slot in the next `days` days, or null. */
export function nextAvailable(input: Omit<SlotInput, "days" | "fromDate"> & { days?: number }): Date | null {
  const now = input.now ?? new Date();
  const days = generateSlots({ ...input, fromDate: addisDateOf(now), days: input.days ?? 14 });
  for (const d of days) if (d.slots[0]) return d.slots[0].startsAt;
  return null;
}

/** True if `startsAt` is a valid generated slot (used when creating a booking, so clients cannot invent times). */
export function isValidSlot(input: Omit<SlotInput, "days" | "fromDate">, startsAt: Date): boolean {
  const date = addisDateOf(startsAt);
  const [day] = generateSlots({ ...input, fromDate: date, days: 1 });
  return !!day?.slots.some((s) => s.startsAt.getTime() === startsAt.getTime());
}
