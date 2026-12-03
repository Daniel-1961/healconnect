// Time zone helpers. All professional schedules are in Africa/Addis_Ababa (UTC+3, no daylight saving).
import { TIMEZONE_ADDIS } from "./constants";

/** Format a time in a zone, for example "3:00 PM". */
export function formatTime(date: Date | string, timeZone: string = TIMEZONE_ADDIS, locale = "en-US"): string {
  return new Intl.DateTimeFormat(locale, { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(date));
}

export function formatDate(date: Date | string, timeZone: string = TIMEZONE_ADDIS, locale = "en-US"): string {
  return new Intl.DateTimeFormat(locale, { timeZone, weekday: "short", month: "short", day: "numeric" }).format(
    new Date(date),
  );
}

/** FR-26: show client local time and professional's Addis time together. */
export function dualTime(date: Date | string, clientZone: string): { local: string; addis: string; same: boolean } {
  const local = `${formatDate(date, clientZone)} ${formatTime(date, clientZone)}`;
  const addis = `${formatDate(date, TIMEZONE_ADDIS)} ${formatTime(date, TIMEZONE_ADDIS)}`;
  return { local, addis, same: local === addis };
}

export function formatMoney(amount: number, currency: "ETB" | "USD"): string {
  return currency === "ETB" ? `${amount.toLocaleString("en-US")} ETB` : `$${amount.toLocaleString("en-US")}`;
}
