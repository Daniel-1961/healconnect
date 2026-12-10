// One formatter for dates, times, the Ethiopian clock and money (review CON-02, CON-04).
// Names come from our own tables, not the browser's Intl data, because many phone browsers do not ship
// Afaan Oromo (and some not Amharic): the same booking must read the same everywhere.
import { TIMEZONE_ADDIS } from "./constants";
import { formatEthiopian } from "./ethiopian-date";

/** Non-breaking space: keeps "10:00 AM" and "500 ETB" on one line. */
const NBSP = "\u00A0";

export type UiLang = "en" | "am" | "om";
export const uiLang = (lang?: string | null): UiLang => (lang === "am" || lang === "om" ? lang : "en");

export interface FormatOptions {
  lang?: string | null;
  timeZone?: string;
}

const WEEKDAYS: Record<UiLang, string[]> = {
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  am: ["እሑድ", "ሰኞ", "ማክሰ", "ረቡዕ", "ሐሙስ", "ዓርብ", "ቅዳሜ"],
  om: ["Dil", "Wix", "Kib", "Rob", "Kam", "Jim", "San"],
};
const WEEKDAYS_LONG: Record<UiLang, string[]> = {
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  am: ["እሑድ", "ሰኞ", "ማክሰኞ", "ረቡዕ", "ሐሙስ", "ዓርብ", "ቅዳሜ"],
  om: ["Dilbata", "Wiixata", "Kibxata", "Roobii", "Kamiisa", "Jimaata", "Sanbata"],
};
const MONTHS: Record<UiLang, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  am: ["ጃን", "ፌብ", "ማርች", "ኤፕሪ", "ሜይ", "ጁን", "ጁላይ", "ኦገስ", "ሴፕቴ", "ኦክቶ", "ኖቬም", "ዲሴም"],
  om: ["Ama", "Gur", "Bit", "Elb", "Cam", "Wax", "Ado", "Hag", "Ful", "Onk", "Sad", "Mud"],
};
/** International clock: before and after noon */
const DAY_PERIOD: Record<UiLang, [string, string]> = {
  en: ["AM", "PM"],
  am: ["ጥዋት", "ከሰዓት"],
  om: ["WD", "WB"],
};
/**
 * Ethiopian clock: the day starts at 6:00 (1 o'clock in the morning). Four parts of the day.
 * Order: night (0-6), morning (6-12), afternoon (12-18), evening (18-24). Wording to confirm with native speakers.
 */
const ETH_PERIOD: Record<UiLang, [string, string, string, string]> = {
  en: ["night", "morning", "afternoon", "evening"],
  am: ["ከሌሊቱ", "ከጠዋቱ", "ከሰዓት", "ከምሽቱ"],
  om: ["halkan", "ganama", "waaree booda", "galgala"],
};
const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  weekday: number; // 0 = Sunday
  hour: number; // 0-23
  minute: number;
}

export function zonedParts(date: Date | string, timeZone: string = TIMEZONE_ADDIS): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .formatToParts(new Date(date))
    .reduce<Record<string, string>>((acc, p) => ({ ...acc, [p.type]: p.value }), {});
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAY_INDEX[parts.weekday ?? "Sun"] ?? 0,
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "10:00 AM", "10:00 ጥዋት", "10:00 WD" */
export function fmtTime(date: Date | string, o: FormatOptions = {}): string {
  const lang = uiLang(o.lang);
  const p = zonedParts(date, o.timeZone);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${h12}:${pad(p.minute)}${NBSP}${DAY_PERIOD[lang][p.hour < 12 ? 0 : 1]}`;
}

/** Ethiopian clock: "4:00 morning", "ከጠዋቱ 4:00", "4:00 ganama" (for 10:00 AM). */
export function fmtEthiopianClock(date: Date | string, o: FormatOptions = {}): string {
  const lang = uiLang(o.lang);
  const p = zonedParts(date, o.timeZone ?? TIMEZONE_ADDIS);
  const eh = (p.hour + 6) % 12 === 0 ? 12 : (p.hour + 6) % 12;
  const period = ETH_PERIOD[lang][Math.floor(p.hour / 6)]!;
  const time = `${eh}:${pad(p.minute)}`;
  return lang === "am" ? `${period}${NBSP}${time}` : `${time}${NBSP}${period}`;
}

/** "Sun, Dec 6" (no year: for the coming weeks) */
export function fmtDay(date: Date | string, o: FormatOptions = {}): string {
  const lang = uiLang(o.lang);
  const p = zonedParts(date, o.timeZone);
  const sep = lang === "am" ? "፣ " : ", ";
  return `${WEEKDAYS[lang][p.weekday]}${sep}${MONTHS[lang][p.month - 1]} ${p.day}`;
}

/** Full weekday name for a day number (0 = Sunday), e.g. opening hours: "Monday", "ሰኞ", "Wiixata" */
export function weekdayName(day: number, lang?: string): string {
  return WEEKDAYS_LONG[uiLang(lang)][((day % 7) + 7) % 7]!;
}

/** "Dec 6, 2026" (with year: history, documents, expiry dates) */
export function fmtDate(date: Date | string, o: FormatOptions = {}): string {
  const lang = uiLang(o.lang);
  const p = zonedParts(date, o.timeZone);
  return `${MONTHS[lang][p.month - 1]} ${p.day}, ${p.year}`;
}

/** "Sun, Dec 6 · 10:00 AM" */
export function fmtDayTime(date: Date | string, o: FormatOptions = {}): string {
  return `${fmtDay(date, o)} · ${fmtTime(date, o)}`;
}

/** "Dec 6, 2026 · 10:00 AM" */
export function fmtDateTime(date: Date | string, o: FormatOptions = {}): string {
  return `${fmtDate(date, o)} · ${fmtTime(date, o)}`;
}

/** Weekday name alone, short ("Mon") */
export function fmtWeekday(date: Date | string, o: FormatOptions = {}): string {
  return WEEKDAYS[uiLang(o.lang)][zonedParts(date, o.timeZone).weekday]!;
}

/** "Dec 6" */
export function fmtMonthDay(date: Date | string, o: FormatOptions = {}): string {
  const p = zonedParts(date, o.timeZone);
  return `${MONTHS[uiLang(o.lang)][p.month - 1]} ${p.day}`;
}

/** "Hidar 27, 2019" in the reader's language (Ethiopian calendar) */
export function fmtEthiopianDate(date: Date | string, o: FormatOptions = {}): string {
  return formatEthiopian(new Date(date), uiLang(o.lang), o.timeZone ?? TIMEZONE_ADDIS);
}

/** "1,500 ETB", "$40"; signed: "+1,500 ETB", "−$40". Same grouping in every language. */
export function fmtMoney(
  amount: number,
  currency: "ETB" | "USD" | string,
  o: { signed?: boolean } = {},
): string {
  const abs = Math.abs(amount).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const body = currency === "USD" ? `$${abs}` : `${abs}${NBSP}${currency}`;
  if (o.signed) return `${amount < 0 ? "−" : "+"}${body}`;
  return amount < 0 ? `−${body}` : body;
}

/** "320 KB", "2.4 MB" */
export function fmtFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Same calendar day in a zone */
export function sameDay(a: Date | string, b: Date | string, timeZone: string = TIMEZONE_ADDIS): boolean {
  const x = zonedParts(a, timeZone);
  const y = zonedParts(b, timeZone);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

/**
 * Phone numbers in readable groups (SAF-13): "0911 23 45 67", "+251 911 23 45 67". Short codes ("991")
 * and anything else stay as they are. Use the raw number in tel: links.
 */
export function fmtPhone(phone: string): string {
  const d = phone.replace(/[\s-]/g, "");
  const g = (n: string) => `${n.slice(0, 3)} ${n.slice(3, 5)} ${n.slice(5, 7)} ${n.slice(7, 9)}`;
  let m = /^\+?251(\d{9})$/.exec(d);
  if (m) return `+251 ${g(m[1]!)}`;
  m = /^0(\d{9})$/.exec(d);
  if (m) return `0${g(m[1]!)}`;
  return phone.trim();
}

/**
 * A phone number as people type it, in international form (CON-13): "0911 23 45 67", "0911-234567",
 * "911234567", "251911234567" and "00251911234567" all become "+251911234567". Numbers from other countries
 * need their + or 00. Anything else comes back cleaned of spaces, so validation can say what is wrong.
 */
export function normalizePhone(input: string): string {
  let d = input.trim().replace(/[\s\-().]/g, "");
  if (d.startsWith("00")) d = `+${d.slice(2)}`;
  if (/^0[79]\d{8}$/.test(d)) return `+251${d.slice(1)}`;
  if (/^[79]\d{8}$/.test(d)) return `+251${d}`;
  if (/^251[79]\d{8}$/.test(d)) return `+${d}`;
  return d;
}
