// The time picker with all its states (WEB-08): loading, could not load (Try again), nothing free, and
// "Show later dates". Used on Booking and Change time. Abroad, it says which time zone the times are in.
import { Button, ErrorState, Skeleton, TimeSlotPicker } from "@healconnect/ui";
import { CalendarPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../lib/format";
import type { useSlotDays } from "./useSlots";

/** "America/Los_Angeles" -> "Los Angeles" */
export const zoneName = (tz: string) => (tz.split("/").pop() ?? tz).replace(/_/g, " ");

export function SlotPicker({
  slots,
  date,
  onDate,
  slot,
  onSlot,
}: {
  slots: ReturnType<typeof useSlotDays>;
  date: string | null;
  onDate: (d: string) => void;
  slot: string | null;
  onSlot: (s: string) => void;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  if (slots.isLoading) return <Skeleton className="h-40" />;
  if (slots.isError)
    return (
      <ErrorState
        headingLevel={3}
        title={t("booking.slotsError")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void slots.refetch()}
      />
    );
  const none = slots.days.every((d) => d.slots.length === 0);
  const selected =
    date && slots.days.some((d) => d.date === date)
      ? date
      : (slots.days.find((d) => d.slots.length)?.date ?? null);
  return (
    <div className="space-y-3">
      {!f.inAddis && (
        <p className="text-sm text-ink-muted">{t("booking.timesInZone", { zone: zoneName(f.timeZone) })}</p>
      )}
      {none ? (
        <p className="rounded-card bg-page p-6 text-center text-ink-muted">{t("booking.noSlotsAtAll")}</p>
      ) : (
        <TimeSlotPicker
          label={t("booking.daysLabel")}
          slotsLabel={t("booking.timesLabel")}
          days={slots.days}
          selectedDate={selected}
          onSelectDate={onDate}
          selectedSlot={slot}
          onSelectSlot={onSlot}
          emptyLabel={t("booking.noSlots")}
        />
      )}
      {slots.canLoadMore && (
        <Button variant="ghost" size="sm" onClick={slots.loadMore} loading={slots.loadingMore}>
          <CalendarPlus className="h-4 w-4" aria-hidden />
          {t("booking.laterDates")}
        </Button>
      )}
    </div>
  );
}
