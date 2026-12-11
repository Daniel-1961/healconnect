import { describe, expect, it } from "vitest";
import {
  addisDateOf,
  addisInstant,
  generateSlots,
  isValidSlot,
  nextAvailable,
  stepFor,
  weekdayOf,
} from "./slots";

// Monday 7 Dec 2026, 06:00 Addis (03:00 UTC)
const NOW = new Date("2026-12-07T03:00:00Z");
const weekly = [
  { weekday: 1, startTime: "09:00", endTime: "12:00" },
  { weekday: 1, startTime: "14:00", endTime: "17:00" },
  { weekday: 2, startTime: "09:00", endTime: "11:00" },
];
const fmt = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(11, 16);

describe("slot generation (FR-13)", () => {
  it("knows weekdays and Addis dates", () => {
    expect(weekdayOf("2026-12-07")).toBe(1);
    expect(addisDateOf(new Date("2026-12-07T22:30:00Z"))).toBe("2026-12-08"); // 01:30 Addis next day
    expect(addisInstant("2026-12-07", 9 * 60).toISOString()).toBe("2026-12-07T06:00:00.000Z");
  });

  it("creates hourly 50-minute slots inside working hours, in Addis time", () => {
    const [mon, tue] = generateSlots({
      weekly,
      timeOff: [],
      busy: [],
      durationMinutes: 50,
      fromDate: "2026-12-07",
      days: 2,
      now: NOW,
    });
    expect(mon!.slots.map((s) => fmt(s.startsAt))).toEqual([
      "09:00",
      "10:00",
      "11:00",
      "14:00",
      "15:00",
      "16:00",
    ]);
    expect(fmt(mon!.slots[0]!.endsAt)).toBe("09:50");
    expect(tue!.slots.map((s) => fmt(s.startsAt))).toEqual(["09:00", "10:00"]);
  });

  it("creates 30-minute slots every 30 minutes", () => {
    expect(stepFor(30)).toBe(30);
    expect(stepFor(50)).toBe(60);
    expect(stepFor(90)).toBe(120);
    const [, tue] = generateSlots({
      weekly,
      timeOff: [],
      busy: [],
      durationMinutes: 30,
      fromDate: "2026-12-07",
      days: 2,
      now: NOW,
    });
    expect(tue!.slots.map((s) => fmt(s.startsAt))).toEqual(["09:00", "09:30", "10:00", "10:30"]);
  });

  it("never offers a slot that does not fit before the end of the block", () => {
    const [mon] = generateSlots({
      weekly,
      timeOff: [],
      busy: [],
      durationMinutes: 90,
      fromDate: "2026-12-07",
      days: 1,
      now: NOW,
    });
    // 09:00-10:30 fits; 11:00-12:30 does not fit before 12:00
    expect(mon!.slots.map((s) => fmt(s.startsAt))).toEqual(["09:00", "14:00"]);
  });

  it("removes slots that overlap existing bookings or holds", () => {
    const busy = [
      { startsAt: addisInstant("2026-12-07", 10 * 60), endsAt: addisInstant("2026-12-07", 10 * 60 + 50) },
    ];
    const [mon] = generateSlots({
      weekly,
      timeOff: [],
      busy,
      durationMinutes: 50,
      fromDate: "2026-12-07",
      days: 1,
      now: NOW,
    });
    expect(mon!.slots.map((s) => fmt(s.startsAt))).not.toContain("10:00");
    // A 30-min booking at 10:30 blocks both 10:00 (overlaps) and 10:30 slots for 30-min sessions
    const busy2 = [
      { startsAt: addisInstant("2026-12-07", 10 * 60 + 30), endsAt: addisInstant("2026-12-07", 11 * 60) },
    ];
    const [mon2] = generateSlots({
      weekly,
      timeOff: [],
      busy: busy2,
      durationMinutes: 50,
      fromDate: "2026-12-07",
      days: 1,
      now: NOW,
    });
    expect(mon2!.slots.map((s) => fmt(s.startsAt))).not.toContain("10:00");
    expect(mon2!.slots.map((s) => fmt(s.startsAt))).toContain("11:00");
  });

  it("skips days off", () => {
    const [mon, tue] = generateSlots({
      weekly,
      timeOff: [{ startDate: "2026-12-07", endDate: "2026-12-07" }],
      busy: [],
      durationMinutes: 50,
      fromDate: "2026-12-07",
      days: 2,
      now: NOW,
    });
    expect(mon!.slots).toHaveLength(0);
    expect(tue!.slots.length).toBeGreaterThan(0);
  });

  it("respects the 2-hour minimum notice", () => {
    const at1030 = new Date("2026-12-07T07:30:00Z"); // 10:30 Addis
    const [mon] = generateSlots({
      weekly,
      timeOff: [],
      busy: [],
      durationMinutes: 50,
      fromDate: "2026-12-07",
      days: 1,
      now: at1030,
    });
    expect(mon!.slots.map((s) => fmt(s.startsAt))).toEqual(["14:00", "15:00", "16:00"]);
  });

  it("with no notice (demo), offers the next slot that has not started yet", () => {
    const at1030 = new Date("2026-12-07T07:30:00Z"); // 10:30 Addis
    const [mon] = generateSlots({
      weekly,
      timeOff: [],
      busy: [],
      durationMinutes: 30,
      fromDate: "2026-12-07",
      days: 1,
      now: at1030,
      minNoticeMinutes: 0,
    });
    expect(mon!.slots.map((s) => fmt(s.startsAt)).slice(0, 3)).toEqual(["10:30", "11:00", "11:30"]);
  });

  it("finds the next available slot and validates requested times", () => {
    const next = nextAvailable({ weekly, timeOff: [], busy: [], durationMinutes: 50, now: NOW });
    expect(next?.toISOString()).toBe("2026-12-07T06:00:00.000Z");
    const input = { weekly, timeOff: [], busy: [], durationMinutes: 50, now: NOW };
    expect(isValidSlot(input, addisInstant("2026-12-07", 9 * 60))).toBe(true);
    expect(isValidSlot(input, addisInstant("2026-12-07", 9 * 60 + 15))).toBe(false); // not on the grid
    expect(isValidSlot(input, addisInstant("2026-12-07", 19 * 60))).toBe(false); // outside hours
  });

  it("returns null when there is no availability", () => {
    expect(nextAvailable({ weekly: [], timeOff: [], busy: [], durationMinutes: 50, now: NOW })).toBeNull();
  });
});
