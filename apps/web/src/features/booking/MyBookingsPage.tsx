// Prompt 7: My bookings (upcoming, past). Join, change time, cancel within policy, one-tap rebook, pay now,
// rate, free follow-up, contact details (section 5).
import { type BookingDto, type PaymentStartDto, fmtMoney, fmtPhone, joinWindow } from "@healconnect/shared";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  sessionTypeIcons,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Clock, type LucideIcon, Mail, MapPin, Phone } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api, assetUrl } from "../../lib/api";
import { BookingTime } from "./BookingTime";
import { apiErrorMessage } from "../../lib/forms";
import { useFormat } from "../../lib/format";
import { useNow } from "../../lib/useNow";
import { PhoneSessionPanel, inPhoneWindow } from "../session/PhoneSessionPanel";
import { ReviewDialog } from "../reviews/ReviewDialog";
import { RescheduleDialog } from "./RescheduleDialog";

export default function MyBookingsPage() {
  const { t } = useTranslation();
  return (
    <div className="hc-container max-w-3xl py-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-navy">{t("bookings.title")}</h1>
        <Button asChild variant="secondary" size="sm">
          <Link to="/account">{t("nav.account")}</Link>
        </Button>
      </div>
      <Tabs defaultValue="upcoming" className="mt-6">
        <TabsList>
          <TabsTrigger value="upcoming">{t("bookings.upcoming")}</TabsTrigger>
          <TabsTrigger value="past">{t("bookings.past")}</TabsTrigger>
        </TabsList>
        <TabsContent value="upcoming">
          <BookingList scope="upcoming" />
        </TabsContent>
        <TabsContent value="past">
          <BookingList scope="past" />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function BookingList({ scope }: { scope: "upcoming" | "past" }) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["bookings", scope],
    queryFn: () => api.get<BookingDto[]>("/bookings", { scope }),
    refetchInterval: scope === "upcoming" ? 60_000 : false,
  });
  if (q.isLoading)
    return (
      <div className="space-y-3">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-40" />
        ))}
      </div>
    );
  if (q.isError)
    return (
      <ErrorState title={t("common.errorTitle")} retryLabel={t("common.retry")} onRetry={() => q.refetch()} />
    );
  if (!q.data?.length)
    return (
      <EmptyState
        icon={CalendarPlus}
        title={scope === "upcoming" ? t("bookings.emptyUpcoming") : t("bookings.emptyPast")}
        description={scope === "upcoming" ? t("bookings.emptyUpcomingBody") : undefined}
        action={
          <Button asChild>
            <Link to="/find">{t("nav.find")}</Link>
          </Button>
        }
      />
    );
  return (
    <ul className="space-y-3">
      {q.data.map((b) => (
        <li key={b.id}>
          <BookingCard b={b} />
        </li>
      ))}
    </ul>
  );
}

function BookingCard({ b }: { b: BookingDto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [moveOpen, setMoveOpen] = React.useState(false);
  const [reviewOpen, setReviewOpen] = React.useState(false);
  const Icon = sessionTypeIcons[b.sessionType];
  const fmt = useFormat();
  const held = b.status === "HELD" && !!b.holdExpiresAt;
  // Every second while a hold counts down, otherwise often enough for Join to appear on time (WEB-10)
  const now = useNow(held ? 1000 : 15_000);
  const online = ["VIDEO", "VOICE", "CHAT"].includes(b.sessionType);
  const { opensAt, closesAt } = joinWindow(b);
  const confirmedOnline = b.status === "CONFIRMED" && online;
  const canJoin = confirmedOnline && now >= opensAt && now < closesAt;
  const minutesToOpen = Math.ceil((opensAt - now) / 60_000);
  const holdLeft = held ? new Date(b.holdExpiresAt!).getTime() - now : 0;
  const holdValid = held && holdLeft > 0;
  const holdEnded = held && holdLeft <= 0;
  const refresh = () => qc.invalidateQueries({ queryKey: ["bookings"] });
  // When the hold runs out, ask the server once, so the card shows the booking as it now is
  React.useEffect(() => {
    if (holdEnded) void qc.invalidateQueries({ queryKey: ["bookings"] });
  }, [holdEnded, qc]);

  const cancel = useMutation({
    mutationFn: () => api.post(`/bookings/${b.id}/cancel`, {}),
    onSuccess: () => {
      setCancelOpen(false);
      void refresh();
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const payNow = useMutation({
    mutationFn: () => api.post<PaymentStartDto>("/payments/start", { bookingId: b.id }),
    // No checkout URL: the earlier checkout was already paid, so show the updated booking
    onSuccess: (r) => (r.checkoutUrl ? window.location.assign(r.checkoutUrl) : void refresh()),
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const unlock = useMutation({
    mutationFn: () => api.post(`/bookings/${b.id}/unlock-contact`),
    onSuccess: () => void refresh(),
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });

  return (
    <Card>
      <div className="flex gap-4">
        <Avatar name={b.professional.fullName} src={assetUrl(b.professional.photoUrl)} size={52} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-semibold text-navy">
                {[b.professional.title, b.professional.fullName].filter(Boolean).join(" ")}
              </p>
              <p className="text-sm text-ink-muted">{t(`types.${b.professional.type}`)}</p>
            </div>
            <StatusBadge family="booking" status={b.status} t={t} />
          </div>
          <BookingTime startsAt={b.startsAt} className="mt-2 block" />
          <p className="text-sm text-ink-muted">
            <span className="inline-flex items-center gap-1">
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {t(`sessionTypes.${b.sessionType}`)}
            </span>{" "}
            · {t("common.minutes", { count: b.durationMinutes })} ·{" "}
            {b.price === 0 ? t("common.free") : fmtMoney(b.price, b.currency)}
          </p>
          {b.client.displayName && b.client.displayName.includes("(") && (
            <p className="text-sm text-ink-muted">{b.client.displayName}</p>
          )}
        </div>
      </div>

      {b.status === "PENDING_ACCEPT" && (
        <Alert className="mt-4" tone="warning">
          {t("booking.pendingAccept")}
        </Alert>
      )}
      {holdValid && (
        <Alert className="mt-4" tone="warning" icon={Clock}>
          {/* role=timer is not read out every second; the time is read when the reader reaches it */}
          <span role="timer" className="font-semibold tabular-nums">
            {t("booking.holdExpires", { time: countdown(holdLeft) })}
          </span>
          <span className="block">{t("bookings.holdPayHint")}</span>
        </Alert>
      )}
      {holdEnded && (
        <Alert className="mt-4" tone="danger">
          {t("booking.holdExpired")}
        </Alert>
      )}
      {b.contact && (
        // Every detail with its own label; the clinic and the direct phone can both be there (WEB-12)
        <div className="mt-4 rounded-card bg-page p-4 text-sm">
          <p className="font-semibold text-navy">{t("bookings.contactTitle")}</p>
          <dl className="mt-2 space-y-2">
            {b.contact.clinicAddress && (
              <ContactRow icon={MapPin} label={t("bookings.clinicAddress")}>
                {b.contact.clinicAddress}
              </ContactRow>
            )}
            {b.contact.clinicPhone && (
              <ContactRow icon={Phone} label={t("bookings.clinicPhone")}>
                <a href={`tel:${b.contact.clinicPhone}`} className="text-teal-dark underline">
                  {fmtPhone(b.contact.clinicPhone)}
                </a>
              </ContactRow>
            )}
            {b.contact.personalPhone && b.contact.personalPhone !== b.contact.clinicPhone && (
              <ContactRow icon={Phone} label={t("bookings.personalPhone")}>
                <a href={`tel:${b.contact.personalPhone}`} className="text-teal-dark underline">
                  {fmtPhone(b.contact.personalPhone)}
                </a>
              </ContactRow>
            )}
            {b.contact.personalEmail && (
              <ContactRow icon={Mail} label={t("bookings.personalEmail")}>
                <a href={`mailto:${b.contact.personalEmail}`} className="break-all text-teal-dark underline">
                  {b.contact.personalEmail}
                </a>
              </ContactRow>
            )}
          </dl>
        </div>
      )}
      {b.sessionType === "PHONE" &&
        b.status === "CONFIRMED" &&
        (inPhoneWindow(b) ? (
          <PhoneSessionPanel bookingId={b.id} />
        ) : (
          <p className="mt-3 text-sm text-ink-muted">{t("session.phoneSession")}</p>
        ))}

      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        {canJoin && (
          <Button asChild>
            <Link to={`/session/${b.id}`}>{t("bookings.join")}</Link>
          </Button>
        )}
        {confirmedOnline && now < opensAt && (
          <span className="self-center text-sm text-ink-muted">
            {minutesToOpen <= 60
              ? t("bookings.joinOpensIn", { minutes: minutesToOpen })
              : t("bookings.joinSoon")}
          </span>
        )}
        {holdValid && (
          <Button onClick={() => payNow.mutate()} loading={payNow.isPending}>
            {t("bookings.payNow")}
          </Button>
        )}
        {holdEnded && (
          <Button asChild>
            <Link to={`/book/${b.professional.slug}`}>{t("booking.confirmFindAnother")}</Link>
          </Button>
        )}
        {b.canReschedule && (
          <Button variant="secondary" onClick={() => setMoveOpen(true)}>
            {t("bookings.reschedule")}
          </Button>
        )}
        {b.canCancel && (
          <Button variant="ghost" onClick={() => setCancelOpen(true)}>
            {t("bookings.cancel")}
          </Button>
        )}
        {b.status === "COMPLETED" && (
          <>
            {!b.reviewed && (
              <Button variant="secondary" onClick={() => setReviewOpen(true)}>
                {t("bookings.review")}
              </Button>
            )}
            {b.followUpUntil && (
              <Button asChild variant="secondary">
                <Link to={`/book/${b.professional.slug}?followUp=1`}>{t("bookings.followUp")}</Link>
              </Button>
            )}
            {b.followUpUntil && (
              <span className="self-center text-sm text-ink-muted">
                {t("bookings.followUpUntil", { date: fmt.date(b.followUpUntil) })}
              </span>
            )}
          </>
        )}
        {["COMPLETED", "CANCELLED", "NO_SHOW", "REFUNDED"].includes(b.status) && (
          <Button asChild variant="ghost">
            <Link to={`/book/${b.professional.slug}`}>{t("bookings.rebook")}</Link>
          </Button>
        )}
        {b.canUnlockContact && !b.contact?.personalPhone && (
          <Button variant="ghost" size="sm" onClick={() => unlock.mutate()} className="text-ink-muted">
            {t("bookings.contactTitle")}
          </Button>
        )}
      </div>

      <Dialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={t("bookings.cancelTitle")}
        description={
          b.status === "HELD"
            ? undefined
            : b.refundPercent > 0
              ? t("bookings.cancelRefund", { percent: b.refundPercent })
              : t("bookings.cancelNoRefund")
        }
        closeLabel={t("common.close")}
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
            {t("bookings.cancelConfirm")}
          </Button>
          <Button variant="secondary" onClick={() => setCancelOpen(false)}>
            {t("common.back")}
          </Button>
        </div>
      </Dialog>
      {moveOpen && (
        <RescheduleDialog
          b={b}
          endpoint={`/bookings/${b.id}/reschedule`}
          title={t("bookings.reschedule")}
          successMessage={t("common.saved")}
          onClose={() => setMoveOpen(false)}
          onMoved={() => void refresh()}
        />
      )}
      {reviewOpen && b.sessionId && (
        <ReviewDialog sessionId={b.sessionId} onClose={() => setReviewOpen(false)} />
      )}
    </Card>
  );
}

function ContactRow({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden />
      <div className="min-w-0">
        <dt className="text-xs text-ink-muted">{label}</dt>
        <dd className="text-ink">{children}</dd>
      </div>
    </div>
  );
}

/** "14:05" for minutes and seconds left. */
function countdown(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
