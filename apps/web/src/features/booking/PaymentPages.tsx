// Payment return screen (polls the server-side verify), confirmed screen, and the dev-only mock checkout.
import { formatMoney } from "@healconnect/shared";
import { Alert, Button, Card, Spinner } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleX, FlaskConical } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { API_URL, api } from "../../lib/api";

interface PayStatus {
  reference: string;
  status: string;
  bookingId: string | null;
  bookingStatus: string | null;
  amount: number;
  currency: "ETB" | "USD";
}

export function PaymentReturnPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ref = params.get("ref") ?? "";
  const q = useQuery({
    queryKey: ["payment", ref],
    queryFn: () => api.get<PayStatus>(`/payments/${encodeURIComponent(ref)}`),
    refetchInterval: (query) => (query.state.data?.status === "PENDING" ? 2500 : false),
    enabled: !!ref,
  });
  const s = q.data;
  React.useEffect(() => {
    if (s?.status === "SUCCESSFUL" && s.bookingId)
      navigate(`/bookings/${s.bookingId}/confirmed`, { replace: true });
  }, [s, navigate]);

  if (!s || s.status === "PENDING" || s.status === "SUCCESSFUL") {
    return (
      <div className="hc-container flex flex-col items-center py-24 text-center">
        <Spinner label={t("payment.processing")} />
        <p className="text-lg font-medium text-navy">{t("payment.processing")}</p>
      </div>
    );
  }
  const title =
    s.status === "CANCELLED"
      ? t("payment.cancelled")
      : s.status === "EXPIRED"
        ? t("payment.expired")
        : t("payment.failed");
  return (
    <div className="hc-container flex justify-center py-16">
      <Card className="max-w-md p-8 text-center">
        <CircleX className="mx-auto h-14 w-14 text-danger" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold text-navy">{title}</h1>
        <p className="mt-2 text-ink-muted">{t("payment.failedBody")}</p>
        <div className="mt-6 flex flex-col gap-2">
          {s.bookingStatus === "HELD" && (
            <Button asChild size="lg">
              <Link to="/bookings">{t("payment.tryAgain")}</Link>
            </Button>
          )}
          <Button asChild variant="secondary">
            <Link to="/find">{t("nav.find")}</Link>
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function BookingConfirmedPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const q = useQuery({
    queryKey: ["booking", id],
    queryFn: () => api.get<{ status: string }>(`/bookings/${id}`),
  });
  const pending = q.data?.status === "PENDING_ACCEPT";
  return (
    <div className="hc-container flex justify-center py-16">
      <Card className="max-w-md p-8 text-center">
        <CheckCircle2 className="mx-auto h-14 w-14 text-success" aria-hidden />
        <h1 className="mt-4 text-2xl font-bold text-navy">
          {pending ? t("payment.success") : t("booking.confirmed")}
        </h1>
        <p className="mt-2 text-ink-muted">
          {pending ? t("booking.pendingAccept") : t("booking.confirmedBody")}
        </p>
        <Button asChild size="lg" className="mt-6">
          <Link to="/bookings">{t("booking.seeBookings")}</Link>
        </Button>
      </Card>
    </div>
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
    window.location.assign(`/pay/return?ref=${encodeURIComponent(ref)}`);
  };
  return (
    <div className="hc-container flex justify-center py-16">
      <Card className="w-full max-w-md p-8">
        <Alert tone="warning" icon={FlaskConical} title={t("payment.mockTitle")}>
          {t("payment.mockBody")}
        </Alert>
        <p className="mt-6 text-sm text-ink-muted">HealConnect appointment</p>
        <p className="text-3xl font-bold text-navy">{formatMoney(amount, currency)}</p>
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
