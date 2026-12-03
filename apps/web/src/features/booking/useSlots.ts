import { type SlotDayDto, formatTime } from "@healconnect/shared";
import type { SlotDay } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";

export const clientTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const isAbroad = () => clientTimezone() !== "Africa/Addis_Ababa";

/** Loads 14 days of free slots and shapes them for the TimeSlotPicker (Ethiopian + Gregorian dates). */
export function useSlotDays(
  professionalId: string | undefined,
  durationMinutes: number,
  facilityId?: string,
) {
  const { i18n } = useTranslation();
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const q = useQuery({
    queryKey: ["slots", professionalId, durationMinutes, facilityId, i18n.language],
    queryFn: () =>
      api.get<{ days: SlotDayDto[] }>(`/professionals/${professionalId}/slots`, {
        from: today,
        days: 14,
        durationMinutes,
        facilityId,
      }),
    enabled: !!professionalId,
    staleTime: 20_000,
  });
  const tz = clientTimezone();
  const locale = i18n.language === "am" ? "am-ET" : i18n.language === "om" ? "om-ET" : "en-US";
  const days: SlotDay[] = (q.data?.days ?? []).map((d) => {
    const noon = new Date(`${d.date}T12:00:00+03:00`);
    return {
      date: d.date,
      weekdayLabel: noon.toLocaleDateString(locale, { weekday: "short", timeZone: "Africa/Addis_Ababa" }),
      dayLabel: noon.toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        timeZone: "Africa/Addis_Ababa",
      }),
      ethiopianLabel: d.ethiopianDate.replace(/,\s*\d{4}$/, ""),
      // For clients abroad, the button shows their own time; the review screen shows both (FR-26)
      slots: d.slots.map((s) => ({ startsAt: s.startsAt, label: formatTime(s.startsAt, tz, locale) })),
    };
  });
  return { ...q, days };
}
