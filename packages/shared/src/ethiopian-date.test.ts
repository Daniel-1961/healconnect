import { describe, expect, it } from "vitest";
import { formatEthiopian, fromEthiopian, toEthiopian } from "./ethiopian-date";

describe("Ethiopian calendar", () => {
  it("Ethiopian new year 2019 E.C. is 11 September 2026", () => {
    expect(toEthiopian(2026, 9, 11)).toEqual({ year: 2019, month: 1, day: 1 });
  });
  it("Ethiopian Christmas (Tahsas 29, 2018) is 7 January 2026", () => {
    expect(toEthiopian(2026, 1, 7)).toEqual({ year: 2018, month: 4, day: 29 });
  });
  it("Pagume 5 2018 is 10 September 2026", () => {
    expect(toEthiopian(2026, 9, 10)).toEqual({ year: 2018, month: 13, day: 5 });
  });
  it("round-trips", () => {
    for (const [y, m, d] of [
      [2024, 2, 29],
      [2026, 12, 3],
      [2027, 9, 12],
      [2030, 6, 15],
    ] as const) {
      expect(fromEthiopian(toEthiopian(y, m, d))).toEqual({ year: y, month: m, day: d });
    }
  });
  it("formats in Amharic", () => {
    // 3 Dec 2026 12:00 Addis = Hidar 24, 2019
    expect(formatEthiopian(new Date("2026-12-03T09:00:00Z"), "am")).toBe("ኅዳር 24, 2019");
  });
});
