import { describe, expect, it } from "vitest";
import {
  fmtDay,
  fmtDate,
  fmtEthiopianClock,
  fmtFileSize,
  fmtMoney,
  fmtPhone,
  normalizePhone,
  fmtTime,
  weekdayName,
  zonedParts,
} from "./format";

// 2026-12-06 07:00 UTC = Sunday 10:00 in Addis Ababa
const d = "2026-12-06T07:00:00Z";

describe("format (CON-02, CON-04)", () => {
  it("reads the parts in the given zone", () => {
    expect(zonedParts(d)).toMatchObject({ year: 2026, month: 12, day: 6, weekday: 0, hour: 10, minute: 0 });
    expect(zonedParts(d, "America/Los_Angeles")).toMatchObject({ day: 5, hour: 23 });
  });
  it("formats time and day in every language, time and AM/PM kept together", () => {
    expect(fmtTime(d)).toBe("10:00 AM");
    expect(fmtTime(d, { lang: "am" })).toBe("10:00 ጥዋት");
    expect(fmtTime(d, { lang: "om" })).toBe("10:00 WD");
    expect(fmtDay(d)).toBe("Sun, Dec 6");
    expect(fmtDay(d, { lang: "am" })).toBe("እሑድ፣ ዲሴም 6");
    expect(fmtDay(d, { lang: "om" })).toBe("Dil, Mud 6");
    expect(fmtDate(d, { lang: "om" })).toBe("Mud 6, 2026");
  });
  it("gives the Ethiopian clock (6 hours apart, four parts of the day)", () => {
    expect(fmtEthiopianClock(d)).toBe("4:00 morning");
    expect(fmtEthiopianClock(d, { lang: "am" })).toBe("ከጠዋቱ 4:00");
    expect(fmtEthiopianClock("2026-12-06T03:00:00Z", { lang: "om" })).toBe("12:00 ganama"); // 6:00 AM
    expect(fmtEthiopianClock("2026-12-06T11:30:00Z")).toBe("8:30 afternoon"); // 2:30 PM
    expect(fmtEthiopianClock("2026-12-06T16:00:00Z")).toBe("1:00 evening"); // 7:00 PM
    expect(fmtEthiopianClock("2026-12-06T23:00:00Z")).toBe("8:00 night"); // 2:00 AM
  });
  it("formats money one way", () => {
    expect(fmtMoney(1500, "ETB")).toBe("1,500 ETB");
    expect(fmtMoney(40, "USD")).toBe("$40");
    expect(fmtMoney(680, "ETB", { signed: true })).toBe("+680 ETB");
    expect(fmtMoney(-300, "ETB")).toBe("−300 ETB");
  });
  it("names weekdays in full from our own table", () => {
    expect(weekdayName(1, "en")).toBe("Monday");
    expect(weekdayName(1, "om")).toBe("Wiixata");
    expect(weekdayName(7, "am")).toBe(weekdayName(0, "am"));
  });

  it("groups phone numbers and leaves short codes alone", () => {
    expect(fmtPhone("0911234567")).toBe("0911 23 45 67");
    expect(fmtPhone("+251911234567")).toBe("+251 911 23 45 67");
    expect(fmtPhone("991")).toBe("991");
  });

  it("turns local phone numbers into international form", () => {
    for (const x of [
      "0911 23 45 67",
      "0911-234567",
      "911234567",
      "251911234567",
      "00251911234567",
      "+251 911 234 567",
    ])
      expect(normalizePhone(x)).toBe("+251911234567");
    expect(normalizePhone("0711234567")).toBe("+251711234567");
    expect(normalizePhone("+1 202 555 0100")).toBe("+12025550100");
    expect(normalizePhone("991")).toBe("991");
  });

  it("formats file sizes", () => {
    expect(fmtFileSize(2048)).toBe("2 KB");
    expect(fmtFileSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });
});
