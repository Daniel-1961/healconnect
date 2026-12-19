// Payment return screen (polls the server-side verify), confirmed screen, and the dev-only mock checkout.
import { type ApiError, type BookingDto, fmtMoney } from "@healconnect/shared";
import { Alert, Button, Card, Spinner, StatusBadge } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleX, Clock, FlaskConical, MapPin } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { API_URL, api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { BookingTime } from "./BookingTime";

interface PayStatus {
  reference: string;
  status: string;
  bookingId: string | null;
  bookingStatus: string | null;
  amount: number;
  currency: "ETB" | "USD";
}

// Fast checks right after the checkout; after SLOW_AFTER_MS the page explains the delay instead of spinning
// (WEB-02) and keeps checking slowly. The server also confirms payments by itself, so nothing is lost.
const FAST_POLL_MS = 2500;
const SLOW_POLL_MS = 10_000;
const SLOW_AFTER_MS = 45_000;
const DONE_BOOKING = ["CONFIRMED", "PENDING_ACCEPT", "COMPLETED"];

function ResultCard({
  ok,
  title,
  body,
  children,
}: {
  ok?: boolean;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  const Icon = ok ? CheckCircle2 : ok === false ? CircleX : Clock;
  return (
    <div className="hc-container flex justify-center py-16">
      <Card className="max-w-md p-8 text-center">
        <Icon
          className={`mx-auto h-14 w-14 ${ok ? "text-success" : ok === false ? "text-danger" : "text-teal"}`}
          aria-hidden
        />
        <h1 className="mt-4 text-2xl font-bold text-navy">{title}</h1>
        <p className="mt-2 text-ink-muted">{body}</p>
        <div className="mt-6 flex flex-col gap-2">{children}</div>
      </Card>
    </div>
  );
}

export function PaymentReturnPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ref = params.get("ref") ?? "";
  const [since, setSince] = React.useState(() => Date.now());
  const [now, setNow] = React.useState(() => Date.now());
  // A clock, so the page moves on even if a request hangs
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const slow = now - since > SLOW_AFTER_MS;
  const q = useQuery({
    queryKey: ["payment", ref],
    queryFn: () => api.get<PayStatus>(`/payments/${encodeURIComponent(ref)}`),
    enabled: !!ref,
    retry: (count, err) => count < 2 && (err as ApiError).status !== 404,
    // Keep checking while the payment is open, or paid but the booking is not updated yet
    refetchInterval: (query) => {
      const d = query.state.data;
      if ((query.state.error as ApiError | null)?.status === 404) return false;
      if (d && d.status !== "PENDING" && !(d.status === "SUCCESSFUL" && d.bookingStatus === "HELD"))
        return false;
      return slow ? SLOW_POLL_MS : FAST_POLL_MS;
    },
  });
  const s = q.data;
  React.useEffect(() => {
    if (
      s?.status === "SUCCESSFUL" &&
      s.bookingId &&
      s.bookingStatus &&
      DONE_BOOKING.includes(s.bookingStatus)
    )
      navigate(`/bookings/${s.bookingId}/confirmed`, { replace: true });
  }, [s, navigate]);
  const checkAgain = () => {
    setSince(Date.now());
    void q.refetch();
  };
  const bookingsLink = (
    <Button asChild variant="secondary">
      <Link to="/bookings">{t("nav.myBookings")}</Link>
    </Button>
  );
  const checkAgainButton = (
    <Button size="lg" loading={q.isFetching} onClick={checkAgain}>
      {t("payment.checkAgain")}
    </Button>
  );

  if (!ref || (q.error as ApiError | null)?.status === 404)
    return (
      <ResultCard ok={false} title={t("payment.notFound")} body={t("payment.checkErrorBody")}>
        {bookingsLink}
      </ResultCard>
    );

  if (s?.status === "SUCCESSFUL" && !s.bookingId)
    return (
      <ResultCard ok title={t("payment.success")} body={t("payment.packageBody")}>
        {bookingsLink}
      </ResultCard>
    );

  // Paid, but the time was lost (hold ended and someone else booked it): refunded in full
  if (
    s &&
    (["REFUNDED", "PARTIALLY_REFUNDED"].includes(s.status) ||
      (s.status === "SUCCESSFUL" && ["CANCELLED", "REFUNDED"].includes(s.bookingStatus ?? "")))
  )
    return (
      <ResultCard ok={false} title={t("payment.lostSlotTitle")} body={t("payment.lostSlotBody")}>
        <Button asChild size="lg">
          <Link to="/find">{t("nav.find")}</Link>
        </Button>
        {bookingsLink}
      </ResultCard>
    );

  if (s && ["FAILED", "CANCELLED", "EXPIRED"].includes(s.status)) {
    const title =
      s.status === "CANCELLED"
        ? t("payment.cancelled")
        : s.status === "EXPIRED"
          ? t("payment.expired")
          : t("payment.failed");
    return (
      <ResultCard ok={false} title={title} body={t("payment.failedBody")}>
        {s.bookingStatus === "HELD" && (
          <Button asChild size="lg">
            <Link to="/bookings">{t("payment.tryAgain")}</Link>
          </Button>
        )}
        <Button asChild variant="secondary">
          <Link to="/find">{t("nav.find")}</Link>
        </Button>
      </ResultCard>
    );
  }

  // Still open (or not answered yet). Errors before any answer: say so instead of spinning.
  if (!s && q.isError)
    return (
      <ResultCard title={t("payment.checkError")} body={t("payment.checkErrorBody")}>
        {checkAgainButton}
        {bookingsLink}
      </ResultCard>
    );
  if (slow)
    return (
      <ResultCard title={t("payment.slowTitle")} body={t("payment.slowBody")}>
        {checkAgainButton}
        {bookingsLink}
      </ResultCard>
    );
  return (
    <div className="hc-container flex flex-col items-center py-24 text-center">
      <Spinner label={t("payment.processing")} />
      <p className="text-lg font-medium text-navy">{t("payment.processing")}</p>
    </div>
  );
}

/**
 * The confirmation is built from the booking as it is now (WEB-06): it can be confirmed, waiting for the
 * professional, still unpaid, or cancelled and refunded by the time the client lands here. The text also
 * depends on how the session happens: in person shows the address, phone says we will call.
 */
export function BookingConfirmedPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const { id } = useParams();
  const q = useQuery({
    queryKey: ["booking", id],
    queryFn: () => api.get<BookingDto>(`/bookings/${id}`),
    enabled: !!id,
  });
  const b = q.data;
  const bookingsLink = (
    <Button asChild size="lg">
      <Link to="/bookings">{t("booking.seeBookings")}</Link>
    </Button>
  );

  if (q.isLoading)
    return (
      <div className="hc-container flex justify-center py-24">
        <Spinner label={t("common.loading")} />
      </div>
    );
  if (!b)
    return (
      <div className="hc-container flex justify-center py-16">
        <div className="w-full max-w-md">
          <LoadError headingLevel={1} onRetry={() => q.refetch()} />
          <p className="mt-4 text-center">
            <Link
              to="/bookings"
              className="inline-flex min-h-touch items-center text-teal-dark hover:underline"
            >
              {t("booking.seeBookings")}
            </Link>
          </p>
        </div>
      </div>
    );

  const summary = (
    <div className="rounded-card bg-page p-4 text-left">
      <p className="font-semibold text-navy">
        {[b.professional.title, b.professional.fullName].filter(Boolean).join(" ")}
      </p>
      <p className="text-sm text-ink-muted">
        {t(`sessionTypes.${b.sessionType}`)} · {t("common.minutes", { count: b.durationMinutes })}
      </p>
      <BookingTime startsAt={b.startsAt} className="mt-2 block" />
      <div className="mt-2">
        <StatusBadge family="booking" status={b.status} t={t} />
      </div>
    </div>
  );

  if (b.status === "CANCELLED" || b.status === "REFUNDED") {
    const refunded =
      b.status === "REFUNDED" ||
      b.payment?.status === "REFUNDED" ||
      b.payment?.status === "PARTIALLY_REFUNDED";
    return (
      <ResultCard
        ok={false}
        title={t("booking.confirmCancelledTitle")}
        body={refunded ? t("booking.confirmRefundBody") : t("booking.confirmCancelledBody")}
      >
        {summary}
        <Button asChild size="lg" className="mt-2">
          <Link
            to={b.organization ? `/organizations/${b.organization.slug}` : `/book/${b.professional.slug}`}
          >
            {t("booking.confirmFindAnother")}
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/bookings">{t("booking.seeBookings")}</Link>
        </Button>
      </ResultCard>
    );
  }

  if (b.status === "HELD")
    return (
      <ResultCard
        title={t("booking.confirmHeldTitle")}
        body={t("booking.confirmHeldBody", { time: b.holdExpiresAt ? f.time(b.holdExpiresAt) : "" })}
      >
        {summary}
        <div className="mt-2 flex flex-col">{bookingsLink}</div>
      </ResultCard>
    );

  const pending = b.status === "PENDING_ACCEPT";
  const paid = b.price > 0;
  const title = pending
    ? paid
      ? t("payment.success")
      : t("booking.confirmRequestSent")
    : t("booking.confirmed");
  const how =
    b.sessionType === "PHONE"
      ? t("session.phoneSession")
      : b.sessionType === "IN_PERSON"
        ? t("session.inPersonSession")
        : t("booking.confirmedBody");
  // Stage O5: "Booked with {organization}. We will tell you who your professional is."
  const orgBody =
    b.organization && b.assignment !== "CONFIRMED"
      ? `${t("orgBooking.bookedWith", { name: b.organization.name })} ${how}`
      : null;
  return (
    <ResultCard ok={!pending} title={title} body={pending ? t("booking.pendingAccept") : (orgBody ?? how)}>
      {summary}
      {!pending && b.sessionType === "IN_PERSON" && b.contact?.clinicAddress && (
        <p className="flex items-start gap-2 rounded-card border border-line p-3 text-left text-sm">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden />
          <span>
            <span className="block font-medium text-navy">{t("bookings.clinicAddress")}</span>
            {b.contact.clinicAddress}
          </span>
        </p>
      )}
      <div className="mt-2 flex flex-col">{bookingsLink}</div>
    </ResultCard>
  );
}

/** DEV ONLY: stands in for the Chapa checkout page. Not available in production builds of the API. */
export function MockCheckoutPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const ref = params.get("ref") ?? "";
  const amount = Number(params.get("amount") ?? 0);
  const currency = (params.get("currency") as "ETB" | "USD") ?? "ETB";
  const [busy, setBusy] = React.useState(false);
  const complete = async (outcome: "SUCCESSFUL" | "FAILED" | "CANCELLED") => {
    setBusy(true);
    await fetch(`${API_URL}/payments/mock/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reference: ref, outcome }),
    });
    // Back to where the payment started (a booking, or an organization's subscription); same site only
    const back = params.get("return");
    let target = `/pay/return?ref=${encodeURIComponent(ref)}`;
    try {
      if (back && new URL(back).origin === window.location.origin) target = back;
    } catch {
      /* not a full address: use the default */
    }
    window.location.assign(target);
  };
  return (
    <div className="hc-container flex justify-center py-16">
      <Card className="w-full max-w-md p-8">
        <Alert tone="warning" icon={FlaskConical} title={t("payment.mockTitle")}>
          {t("payment.mockBody")}
        </Alert>
        <p className="mt-6 text-sm text-ink-muted">HealConnect appointment</p>
        <p className="text-3xl font-bold text-navy">{fmtMoney(amount, currency)}</p>
        <p className="mt-1 text-xs text-ink-muted">{ref}</p>
        <div className="mt-6 grid gap-2">
          <Button size="lg" loading={busy} onClick={() => complete("SUCCESSFUL")}>
            {t("payment.mockPay")}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => complete("FAILED")}>
            {t("payment.mockFail")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => complete("CANCELLED")}>
            {t("common.cancel")}
          </Button>
        </div>
      </Card>
    </div>
  );
}
