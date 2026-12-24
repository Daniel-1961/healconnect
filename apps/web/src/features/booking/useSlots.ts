import { type SlotDayDto, TIMEZONE_ADDIS, fmtEthiopianDate, zonedParts } from "@healconnect/shared";
import type { SlotDay } from "@healconnect/ui";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";

export { clientTimezone, isAbroad } from "../../lib/format";

const PAGE_DAYS = 14;
/** "Show later dates" stops after this many days ahead (about 12 weeks). */
const MAX_DAYS = 84;

const addDaysIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Free slots for the TimeSlotPicker, 14 days at a time, with "later dates" (WEB-08). In Ethiopia the days
 * are Addis days and the Ethiopian clock shows under each time. Abroad, the slots are grouped by the
 * reader's own day and show Addis time underneath (WEB-03, FR-26).
 */
export function useSlotDays(
  professionalId: string | undefined,
  durationMinutes: number,
  facilityId?: string,
  /** Stage O5: an organization's free times instead of one professional's */
  orgSlug?: string,
) {
  const { t, i18n } = useTranslation();
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const q = useInfiniteQuery({
    queryKey: [
      "slots",
      orgSlug ? `org:${orgSlug}` : professionalId,
      durationMinutes,
      facilityId,
      i18n.language,
      today,
    ],
    queryFn: ({ pageParam }) =>
      api.get<{ days: SlotDayDto[] }>(
        orgSlug ? `/organizations/${orgSlug}/slots` : `/professionals/${professionalId}/slots`,
        {
          from: addDaysIso(today, pageParam),
          days: PAGE_DAYS,
          durationMinutes,
          ...(orgSlug ? {} : { facilityId }),
        },
      ),
    initialPageParam: 0,
    getNextPageParam: (_last, pages) =>
      pages.length * PAGE_DAYS < MAX_DAYS ? pages.length * PAGE_DAYS : undefined,
    enabled: !!(orgSlug || professionalId),
    staleTime: 20_000,
  });
  const f = useFormat();
  const addis = useFormat(TIMEZONE_ADDIS);
  const raw = q.data?.pages.flatMap((p) => p.days) ?? [];

  let days: SlotDay[];
  if (f.inAddis) {
    days = raw.map((d) => {
      const noon = new Date(`${d.date}T12:00:00+03:00`);
      return {
        date: d.date,
        weekdayLabel: addis.weekday(noon),
        dayLabel: addis.monthDay(noon),
        ethiopianLabel: d.ethiopianDate.replace(/,\s*\d{4}$/, ""),
        slots: d.slots.map((s) => ({
          startsAt: s.startsAt,
          label: f.time(s.startsAt),
          secondaryLabel: f.ethClock(s.startsAt) ?? undefined,
        })),
      };
    });
  } else {
    // Regroup by the reader's own calendar day; a day with no free time still shows (disabled)
    const byDay = new Map<string, SlotDay>();
    const dayOf = (d: Date | string) => {
      const p = zonedParts(d, f.timeZone);
      return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
    };
    const ensure = (key: string, sample: Date) => {
      if (!byDay.has(key))
        byDay.set(key, {
          date: key,
          weekdayLabel: f.weekday(sample),
          dayLabel: f.monthDay(sample),
          ethiopianLabel: fmtEthiopianDate(sample, { lang: i18n.language, timeZone: f.timeZone }).replace(
            /,\s*\d{4}$/,
            "",
          ),
          slots: [],
        });
      return byDay.get(key)!;
    };
    for (const d of raw) {
      const noon = new Date(`${d.date}T12:00:00+03:00`);
      ensure(dayOf(noon), noon);
      for (const s of d.slots) {
        ensure(dayOf(s.startsAt), new Date(s.startsAt)).slots.push({
          startsAt: s.startsAt,
          label: f.time(s.startsAt),
          secondaryLabel: t("booking.addisShort", { time: addis.time(s.startsAt) }),
        });
      }
    }
    days = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    for (const d of days) d.slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }
  return {
    days,
    isLoading: q.isLoading,
    isError: q.isError && !q.data,
    refetch: q.refetch,
    /** Load the next 14 days */
    loadMore: () => void q.fetchNextPage(),
    canLoadMore: !!q.hasNextPage,
    loadingMore: q.isFetchingNextPage,
  };
}
