// When a booking is, the same way everywhere (CON-02): the reader's own date and time, Addis Ababa time when
// the reader is abroad, and the Ethiopian date with the Ethiopian clock ("4:00 morning") for the Addis time.
import { TIMEZONE_ADDIS } from "@healconnect/shared";
import { useTranslation } from "react-i18next";
import { useFormat } from "../../lib/format";

export function BookingTime({ startsAt, className }: { startsAt: string; className?: string }) {
  const { t } = useTranslation();
  const local = useFormat();
  const addis = useFormat(TIMEZONE_ADDIS);
  const eth = addis.ethClock(startsAt);
  return (
    <span className={className}>
      <span className="block font-medium text-ink">{local.dateTime(startsAt)}</span>
      {!local.inAddis && (
        <span className="block text-sm text-ink-muted">
          {t("common.addisTime")}: {addis.dateTime(startsAt)}
        </span>
      )}
      <span className="block text-sm text-ink-muted">
        {addis.ethDate(startsAt)}
        {eth && <> · {t("common.ethiopianTimeValue", { time: eth })}</>}
      </span>
    </span>
  );
}
