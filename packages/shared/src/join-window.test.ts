import { describe, expect, it } from "vitest";
import { GRACE_AFTER_END_MINUTES, JOIN_EARLY_MINUTES, joinWindow } from "./constants";

describe("joinWindow (FR-14)", () => {
  it("opens 10 minutes before the start and closes 15 minutes after the end", () => {
    const w = joinWindow({ startsAt: "2026-12-10T07:00:00.000Z", endsAt: "2026-12-10T07:50:00.000Z" });
    expect(new Date(w.opensAt).toISOString()).toBe("2026-12-10T06:50:00.000Z");
    expect(new Date(w.closesAt).toISOString()).toBe("2026-12-10T08:05:00.000Z");
    expect([JOIN_EARLY_MINUTES, GRACE_AFTER_END_MINUTES]).toEqual([10, 15]);
  });

  it("accepts dates as well as strings, as the API passes Date objects", () => {
    const start = new Date("2026-12-10T07:00:00.000Z");
    const end = new Date("2026-12-10T07:30:00.000Z");
    expect(joinWindow({ startsAt: start, endsAt: end })).toEqual(
      joinWindow({ startsAt: start.toISOString(), endsAt: end.toISOString() }),
    );
  });
});
