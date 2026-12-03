// Ethiopian calendar helpers (SRS 6: "Ethiopian calendar shown beside the Gregorian calendar for bookings").
// Uses the Julian Day Number method. Amete Mihret epoch offset = JDN 1723856.

const ETHIOPIC_EPOCH = 1723856;

export const ETHIOPIAN_MONTHS = {
  en: [
    "Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit",
    "Megabit", "Miyazya", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume",
  ],
  am: ["መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜን"],
  om: [
    "Fulbaana", "Onkoloolessa", "Sadaasa", "Muddee", "Amajjii", "Guraandhala",
    "Bitootessa", "Ebla", "Caamsaa", "Waxabajjii", "Adoolessa", "Hagayya", "Qaammee",
  ],
} as const;

export interface EthiopianDate {
  year: number;
  month: number; // 1-13
  day: number; // 1-30 (Pagume: 1-5 or 6)
}

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045
  );
}

function jdnToGregorian(jdn: number): { year: number; month: number; day: number } {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return {
    day: e - Math.floor((153 * m + 2) / 5) + 1,
    month: m + 3 - 12 * Math.floor(m / 10),
    year: 100 * b + d - 4800 + Math.floor(m / 10),
  };
}

export function toEthiopian(year: number, month: number, day: number): EthiopianDate {
  const jdn = gregorianToJdn(year, month, day);
  const r = (jdn - ETHIOPIC_EPOCH) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);
  return {
    year: 4 * Math.floor((jdn - ETHIOPIC_EPOCH) / 1461) + Math.floor(r / 365) - Math.floor(r / 1460),
    month: Math.floor(n / 30) + 1,
    day: (n % 30) + 1,
  };
}

export function fromEthiopian(e: EthiopianDate): { year: number; month: number; day: number } {
  const jdn = ETHIOPIC_EPOCH + 365 + 365 * (e.year - 1) + Math.floor(e.year / 4) + 30 * e.month + e.day - 31;
  return jdnToGregorian(jdn);
}

/** Calendar date parts of an instant, in a given IANA time zone (default Addis Ababa). */
export function datePartsInZone(date: Date, timeZone = "Africa/Addis_Ababa"): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(date)
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

export function formatEthiopian(date: Date, locale: "en" | "am" | "om" = "en", timeZone = "Africa/Addis_Ababa"): string {
  const g = datePartsInZone(date, timeZone);
  const e = toEthiopian(g.year, g.month, g.day);
  const monthName = ETHIOPIAN_MONTHS[locale][e.month - 1];
  return `${monthName} ${e.day}, ${e.year}`;
}
