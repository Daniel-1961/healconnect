// Prompt 7: My bookings (upcoming, past). Join, change time, cancel within policy, one-tap rebook, pay now,
// rate, free follow-up, contact details (section 5).
import { type BookingDto, type PaymentStartDto, fmtMoney, fmtPhone, joinWindow } from "@healconnect/shared";
import {
  Alert,
  Avatar,
  Button,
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
import {
  ArrowRight,
  Building2,
  CalendarDays,
  CalendarPlus,
  Clock,
  type LucideIcon,
  Mail,
  MapPin,
  Phone,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { api, assetUrl } from "../../lib/api";
import { BookingTime } from "./BookingTime";
import { apiErrorMessage } from "../../lib/forms";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";
import { useNow } from "../../lib/useNow";
import { PhoneSessionPanel, inPhoneWindow } from "../session/PhoneSessionPanel";
import { ReviewDialog } from "../reviews/ReviewDialog";
import { useBookingModal } from "./booking-modal";
import { RescheduleDialog } from "./RescheduleDialog";

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export default function MyBookingsPage() {
  const { t } = useTranslation();
  useSeo(t("bookings.title"));
  return (
    <div>
      {/* Full-width dark clinical header */}
      <section className="relative overflow-hidden bg-inverse text-inverse-fg">
        <svg
          viewBox="0 0 1440 200"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,200 420,70 940,175 1440,45 1440,200" className="fill-teal/15" />
          <polygon points="0,200 280,140 760,200 1220,95 1440,150 1440,200" className="fill-white/5" />
        </svg>
        <div className={`relative py-8 sm:py-10 ${FULL_WIDTH}`}>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-white/90">
            <CalendarDays className="h-3.5 w-3.5 text-[#38B2AC]" aria-hidden />
            {t("nav.myBookings")}
          </span>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {t("bookings.title")}
          </h1>
        </div>
      </section>

      <div className={`py-8 ${FULL_WIDTH}`}>
        <Tabs defaultValue="upcoming">
          <TabsList className="rounded-sm border border-line bg-surface p-1 shadow-soft">
            <TabsTrigger value="upcoming" className="rounded-sm px-5">
              {t("bookings.upcoming")}
            </TabsTrigger>
            <TabsTrigger value="past" className="rounded-sm px-5">
              {t("bookings.past")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="upcoming" className="mt-5">
            <BookingList scope="upcoming" />
          </TabsContent>
          <TabsContent value="past" className="mt-5">
            <BookingList scope="past" />
          </TabsContent>
        </Tabs>
      </div>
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
      <div className="grid gap-5 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-52 rounded-none" />
        ))}
      </div>
    );
  if (q.isError)
    return (
      <ErrorState title={t("common.errorTitle")} retryLabel={t("common.retry")} onRetry={() => q.refetch()} />
    );
  if (!q.data?.length)
    return (
      <div className="border border-line bg-surface py-12 shadow-soft">
        <EmptyState
          icon={CalendarPlus}
          title={scope === "upcoming" ? t("bookings.emptyUpcoming") : t("bookings.emptyPast")}
          description={scope === "upcoming" ? t("bookings.emptyUpcomingBody") : undefined}
          action={
            <Button asChild className="rounded-full px-6">
              <Link to="/find">{t("nav.find")}</Link>
            </Button>
          }
        />
      </div>
    );
  return (
    <ul className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
      {q.data.map((b) => (
        <li key={b.id} className="flex min-w-0">
          <BookingCard b={b} />
        </li>
      ))}
    </ul>
  );
}

const TOP_ACCENT: Record<string, string> = {
  CONFIRMED: "border-t-teal",
  COMPLETED: "border-t-teal",
  HELD: "border-t-warning",
  PENDING_ACCEPT: "border-t-warning",
  CANCELLED: "border-t-line-strong",
  DECLINED: "border-t-danger",
  NO_SHOW: "border-t-danger",
  REFUNDED: "border-t-line-strong",
};

function BookingCard({ b }: { b: BookingDto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { openBooking: openProBooking } = useBookingModal();
  const navigate = useNavigate();
  // Stage O5: an organization booking goes back to the organization, not to the member
  const org = b.organization ?? null;
  const assigning = !!org && b.assignment !== "CONFIRMED";
  const openBooking = (o: { slug: string; followUp?: boolean }) =>
    org ? navigate(`/organizations/${org.slug}`) : openProBooking(o);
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

  const fullName = [b.professional.title, b.professional.fullName].filter(Boolean).join(" ");
  const topBorder = TOP_ACCENT[b.status] ?? "border-t-teal";

  return (
    <article
      className={`flex w-full flex-col justify-between border border-line border-t-4 bg-surface shadow-soft ${topBorder}`}
    >
      <div>
        {/* Card header */}
        <div className="flex items-start justify-between gap-3 border-b border-line bg-page/55 px-5 py-4">
          {assigning ? (
            <Link to={`/organizations/${org!.slug}`} className="group flex min-w-0 items-center gap-3.5">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-teal-soft text-teal">
                <Building2 className="h-6 w-6" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="truncate font-bold text-navy group-hover:text-teal">{org!.name}</p>
                <p className="truncate text-xs font-medium text-ink-muted">{t("orgBooking.organization")}</p>
              </div>
            </Link>
          ) : (
            <Link
              to={`/professionals/${b.professional.slug}`}
              className="group flex min-w-0 items-center gap-3.5"
            >
              <Avatar name={b.professional.fullName} src={assetUrl(b.professional.photoUrl)} size={48} />
              <div className="min-w-0">
                <p className="truncate font-bold text-navy group-hover:text-teal">{fullName}</p>
                <p className="truncate text-xs font-medium text-ink-muted">
                  {org ? t("orgBooking.through", { name: org.name }) : t(`types.${b.professional.type}`)}
                </p>
              </div>
            </Link>
          )}
          <StatusBadge family="booking" status={b.status} t={t} className="shrink-0" />
        </div>

        {/* Card body */}
        <div className="space-y-4 p-5">
          <div className="grid gap-3 border border-line bg-page/35 p-3.5 sm:grid-cols-[1.2fr_1fr] sm:items-center">
            <BookingTime startsAt={b.startsAt} className="block" />
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <span className="inline-flex items-center gap-1.5 border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink">
                <Icon className="h-3.5 w-3.5 text-teal" aria-hidden />
                {t(`sessionTypes.${b.sessionType}`)}
              </span>
              <span className="border border-line bg-surface px-2.5 py-1 text-xs text-ink-muted">
                {t("common.minutes", { count: b.durationMinutes })}
              </span>
              <span className="px-1 text-sm font-bold tabular-nums text-navy">
                {b.price === 0 ? t("common.free") : fmtMoney(b.price, b.currency)}
              </span>
            </div>
          </div>

          {b.client.displayName && b.client.displayName.includes("(") && (
            <p className="text-xs font-medium text-ink-muted">{b.client.displayName}</p>
          )}

          {assigning && b.status === "CONFIRMED" && (
            <Alert className="rounded-none border-l-4 border-l-teal" tone="info" icon={Building2}>
              {t("orgBooking.assigning")}
            </Alert>
          )}
          {b.status === "PENDING_ACCEPT" && (
            <Alert className="rounded-none border-l-4 border-l-warning" tone="warning">
              {t("booking.pendingAccept")}
            </Alert>
          )}
          {holdValid && (
            <Alert className="rounded-none border-l-4 border-l-warning" tone="warning" icon={Clock}>
              {/* role=timer is not read out every second; the time is read when the reader reaches it */}
              <span role="timer" className="font-semibold tabular-nums">
                {t("booking.holdExpires", { time: countdown(holdLeft) })}
              </span>
              <span className="block">{t("bookings.holdPayHint")}</span>
            </Alert>
          )}
          {holdEnded && (
            <Alert className="rounded-none border-l-4 border-l-danger" tone="danger">
              {t("booking.holdExpired")}
            </Alert>
          )}
          {b.contact && (
            // Every detail with its own label; the clinic and the direct phone can both be there (WEB-12)
            <div className="border border-line bg-page/40 p-4 text-sm">
              <p className="text-xs font-bold uppercase tracking-wider text-navy">
                {t("bookings.contactTitle")}
              </p>
              <dl className="mt-2.5 space-y-2">
                {b.contact.clinicAddress && (
                  <ContactRow icon={MapPin} label={t("bookings.clinicAddress")}>
                    {b.contact.clinicAddress}
                  </ContactRow>
                )}
                {b.contact.clinicPhone && (
                  <ContactRow icon={Phone} label={t("bookings.clinicPhone")}>
                    <a href={`tel:${b.contact.clinicPhone}`} className="font-medium text-teal-dark underline">
                      {fmtPhone(b.contact.clinicPhone)}
                    </a>
                  </ContactRow>
                )}
                {b.contact.personalPhone && b.contact.personalPhone !== b.contact.clinicPhone && (
                  <ContactRow icon={Phone} label={t("bookings.personalPhone")}>
                    <a
                      href={`tel:${b.contact.personalPhone}`}
                      className="font-medium text-teal-dark underline"
                    >
                      {fmtPhone(b.contact.personalPhone)}
                    </a>
                  </ContactRow>
                )}
                {b.contact.personalEmail && (
                  <ContactRow icon={Mail} label={t("bookings.personalEmail")}>
                    <a
                      href={`mailto:${b.contact.personalEmail}`}
                      className="break-all font-medium text-teal-dark underline"
                    >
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
              <p className="text-sm text-ink-muted">{t("session.phoneSession")}</p>
            ))}
        </div>
      </div>

      {/* Footer actions */}
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-page/30 px-5 py-3.5">
        {canJoin && (
          <Button asChild size="sm" className="rounded-full px-5">
            <Link to={`/session/${b.id}`}>
              {t("bookings.join")}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </Button>
        )}
        {confirmedOnline && now < opensAt && (
          <span className="self-center text-xs font-medium text-ink-muted">
            {minutesToOpen <= 60
              ? t("bookings.joinOpensIn", { minutes: minutesToOpen })
              : t("bookings.joinSoon")}
          </span>
        )}
        {holdValid && (
          <Button
            size="sm"
            className="rounded-full px-5"
            onClick={() => payNow.mutate()}
            loading={payNow.isPending}
          >
            {t("bookings.payNow")}
          </Button>
        )}
        {holdEnded && (
          <Button
            type="button"
            size="sm"
            className="rounded-full px-5"
            onClick={() => openBooking({ slug: b.professional.slug })}
          >
            {t("booking.confirmFindAnother")}
          </Button>
        )}
        {b.canReschedule && (
          <Button variant="secondary" size="sm" className="rounded-full" onClick={() => setMoveOpen(true)}>
            {t("bookings.reschedule")}
          </Button>
        )}
        {b.canCancel && (
          <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setCancelOpen(true)}>
            {t("bookings.cancel")}
          </Button>
        )}
        {b.status === "COMPLETED" && (
          <>
            {/* Organization sessions are rated for the organization, not the member (stage O6) */}
            {!b.reviewed && (
              <Button
                variant="secondary"
                size="sm"
                className="rounded-full"
                onClick={() => setReviewOpen(true)}
              >
                {t("bookings.review")}
              </Button>
            )}
            {b.followUpUntil && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="rounded-full"
                onClick={() => openBooking({ slug: b.professional.slug, followUp: true })}
              >
                {t("bookings.followUp")}
              </Button>
            )}
            {b.followUpUntil && (
              <span className="self-center text-xs text-ink-muted">
                {t("bookings.followUpUntil", { date: fmt.date(b.followUpUntil) })}
              </span>
            )}
          </>
        )}
        {["COMPLETED", "CANCELLED", "NO_SHOW", "REFUNDED"].includes(b.status) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="rounded-full"
            onClick={() => openBooking({ slug: b.professional.slug })}
          >
            {t("bookings.rebook")}
          </Button>
        )}
        {b.canUnlockContact && !b.contact?.personalPhone && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => unlock.mutate()}
            className="rounded-full text-ink-muted"
          >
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
        <ReviewDialog
          sessionId={b.sessionId}
          organizationName={org?.name}
          onClose={() => setReviewOpen(false)}
        />
      )}
    </article>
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
