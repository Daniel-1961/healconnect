// Move a booking to another free time. Used by clients (My bookings) and professionals (PRO-06).
// Two steps: pick a time, then check old and new side by side before saving (WEB-03).
// The server checks the slot again and tells the other side.
import type { BookingDto } from "@healconnect/shared";
import { Alert, Button, Dialog, useToast } from "@healconnect/ui";
import { useMutation } from "@tanstack/react-query";
import { ArrowDown } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { SlotPicker } from "./SlotPicker";
import { useSlotDays } from "./useSlots";

export function RescheduleDialog({
  b,
  endpoint,
  title,
  description,
  successMessage,
  timeZone,
  onClose,
  onMoved,
}: {
  b: BookingDto;
  /** POST endpoint that takes { startsAt } */
  endpoint: string;
  title: string;
  description?: string;
  successMessage: string;
  /** Zone used for the old and new times. Defaults to the reader's own. */
  timeZone?: string;
  onClose: () => void;
  onMoved?: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const f = useFormat(timeZone);
  // An organization booking moves within the organization's calendar
  const slots = useSlotDays(
    b.organization ? undefined : b.professional.id,
    b.durationMinutes,
    undefined,
    b.organization?.slug,
  );
  const [date, setDate] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(null);
  const [checking, setChecking] = React.useState(false);
  const move = useMutation({
    mutationFn: () => api.post(endpoint, { startsAt: slot }),
    onSuccess: () => {
      toast({ title: successMessage, tone: "success" });
      onMoved?.();
      onClose();
    },
    onError: (e) => {
      // The time was taken meanwhile: back to the picker with fresh times
      if ((e as { code?: string }).code === "SLOT_TAKEN") {
        setChecking(false);
        setSlot(null);
        void slots.refetch();
      }
    },
  });
  const error = move.isError ? (
    <Alert tone="danger" className="mt-4">
      {apiErrorMessage(t, move.error)}
    </Alert>
  ) : null;

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !move.isPending && onClose()}
      title={checking ? t("bookings.confirmMoveTitle") : title}
      description={checking ? undefined : description}
      closeLabel={t("common.close")}
    >
      {checking && slot ? (
        <>
          <dl className="space-y-2 rounded-card border border-line p-4">
            <div>
              <dt className="text-sm text-ink-muted">{t("bookings.oldTime")}</dt>
              <dd className="text-ink-muted line-through">{f.dateTime(b.startsAt)}</dd>
            </div>
            <ArrowDown className="h-4 w-4 text-ink-muted" aria-hidden />
            <div>
              <dt className="text-sm text-ink-muted">{t("bookings.newTime")}</dt>
              <dd className="text-lg font-semibold text-navy">{f.dateTime(slot)}</dd>
              {f.ethClock(slot) && (
                <dd className="text-sm text-ink-muted">
                  {t("common.ethiopianTimeValue", { time: f.ethClock(slot) })}
                </dd>
              )}
            </div>
          </dl>
          {error}
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setChecking(false)} disabled={move.isPending}>
              {t("common.back")}
            </Button>
            <Button loading={move.isPending} onClick={() => move.mutate()}>
              {t("bookings.confirmMove")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm text-ink-muted">
            {t("bookings.currentTime", { time: f.dateTime(b.startsAt) })}
          </p>
          <SlotPicker
            slots={slots}
            date={date}
            onDate={(d) => {
              setDate(d);
              setSlot(null);
            }}
            slot={slot}
            onSlot={setSlot}
          />
          {error}
          <Button
            block
            size="lg"
            className="mt-4"
            disabled={!slot}
            onClick={() => {
              move.reset();
              setChecking(true);
            }}
          >
            {t("common.continue")}
          </Button>
        </>
      )}
    </Dialog>
  );
}
