// The website's date, time and money formatting: the shared formatter bound to the reader's language and
// time zone (review CON-02, CON-04). Use this instead of toLocaleString in screen code.
import {
  TIMEZONE_ADDIS,
  fmtDate,
  fmtDateTime,
  fmtDay,
  fmtDayTime,
  fmtEthiopianClock,
  fmtEthiopianDate,
  fmtMoney,
  fmtMonthDay,
  fmtTime,
  fmtWeekday,
  sameDay,
} from "@healconnect/shared";
import * as React from "react";
import { useTranslation } from "react-i18next";

export const clientTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const isAbroad = () => clientTimezone() !== TIMEZONE_ADDIS;

export function useFormat(timeZone?: string) {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  return React.useMemo(() => {
    const tz = timeZone ?? clientTimezone();
    const o = { lang, timeZone: tz };
    const inAddis = tz === TIMEZONE_ADDIS;
    return {
      lang,
      timeZone: tz,
      inAddis,
      time: (d: Date | string) => fmtTime(d, o),
      day: (d: Date | string) => fmtDay(d, o),
      date: (d: Date | string) => fmtDate(d, o),
      dayTime: (d: Date | string) => fmtDayTime(d, o),
      dateTime: (d: Date | string) => fmtDateTime(d, o),
      weekday: (d: Date | string) => fmtWeekday(d, o),
      monthDay: (d: Date | string) => fmtMonthDay(d, o),
      /** Ethiopian calendar date, e.g. "Hidar 27, 2019" */
      ethDate: (d: Date | string) => fmtEthiopianDate(d, o),
      /**
       * Ethiopian clock for a time shown in Addis Ababa time ("4:00 morning"). Null when the time on screen
       * is in another zone: the Ethiopian clock only makes sense for times in Ethiopia.
       */
      ethClock: (d: Date | string, zone: string = tz) =>
        zone === TIMEZONE_ADDIS ? fmtEthiopianClock(d, { lang, timeZone: TIMEZONE_ADDIS }) : null,
      money: (amount: number, currency: string, opts?: { signed?: boolean }) =>
        fmtMoney(amount, currency, opts),
      isToday: (d: Date | string) => sameDay(d, new Date(), tz),
    };
  }, [lang, timeZone]);
}
