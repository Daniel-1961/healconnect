// Prompt 7: booking flow in 3 screens: session -> time -> review and pay (/book/:slug route).
// Uses shared state and pricing from useBookingFlow.
import { type SessionType, fmtMoney } from "@healconnect/shared";
import { Alert, Avatar, Button, ErrorState, RadioGroup, Spinner, Stepper } from "@healconnect/ui";
import { ArrowLeft, Building2, CalendarDays, Clock, ShieldCheck } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { assetUrl } from "../../lib/api";
import { useSeo } from "../../lib/seo";
import { useCurrency } from "../discovery/useProCard";
import { BookingTime } from "./BookingTime";
import { SlotPicker } from "./SlotPicker";
import { BookingDetailsFields, useBookingFlow } from "./useBookingFlow";

const FULL_WIDTH = "w-full px-4 sm:px-6 lg:px-10 xl:px-14";

export default function BookingPage() {
  const { slug } = useParams();
  const { t } = useTranslation();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  // One call per change: React Router 6 keeps only the last of two quick search-param updates
  const setParam = React.useCallback(
    (patch: Record<string, string | null>, push = false) =>
      setParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === null) n.delete(k);
            else n.set(k, v);
          }
          return n;
        },
        { replace: !push },
      ),
    [setParams],
  );

  const defaultCurrency = useCurrency();
  const followUp = params.get("followUp") === "1";
  useSeo(followUp ? t("booking.followUp") : t("booking.title"));

  const sessionType = (params.get("type") as SessionType | null) ?? null;
  const duration = params.get("len") ? Number(params.get("len")) : null;
  const slot = params.get("start");
  const cur = params.get("cur");
  const currency: "ETB" | "USD" = cur === "USD" || cur === "ETB" ? cur : defaultCurrency;

  // A step needs the choices before it; an address with a later step but missing choices starts earlier
  const wanted = Math.min(2, Math.max(0, Number(params.get("step") ?? 0) || 0));
  const step = wanted >= 1 && (!sessionType || !duration) ? 0 : wanted >= 2 && !slot ? 1 : wanted;
  const setStep = (n: number) => setParam({ step: n ? String(n) : null }, true);

  const setSelection = React.useCallback(
    (patch: {
      type?: SessionType | null;
      len?: number | null;
      start?: string | null;
      cur?: "ETB" | "USD";
      step?: number;
    }) => {
      const next: Record<string, string | null> = {};
      if (patch.type !== undefined) next.type = patch.type;
      if (patch.len !== undefined) next.len = patch.len === null ? null : String(patch.len);
      if (patch.start !== undefined) next.start = patch.start;
      if (patch.cur !== undefined) next.cur = patch.cur;
      if (patch.step !== undefined) next.step = patch.step ? String(patch.step) : null;
      setParam(next);
    },
    [setParam],
  );

  const flow = useBookingFlow({
    slug,
    facilityId: params.get("facility"),
    followUp,
    sessionType,
    duration,
    slot,
    currency,
    setSelection,
  });

  const errorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (flow.error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [flow.error]);

  if (flow.ready && !flow.user)
    return <Navigate to={`/login?from=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (flow.user && flow.user.role !== "CLIENT") return <Navigate to="/" replace />;
  if (flow.pro.isError)
    return (
      <ErrorState
        headingLevel={1}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void flow.pro.refetch()}
      />
    );
  if (!flow.p || !flow.user) return <Spinner label={t("common.loading")} className="py-24" />;

  const p = flow.p;
  const steps = [t("booking.stepType"), t("booking.stepTime"), t("booking.stepReview")];
  const fullName = [p.title, p.fullName].filter(Boolean).join(" ");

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
        <div className={`relative py-7 sm:py-9 ${FULL_WIDTH}`}>
          <Link
            to={`/professionals/${p.slug}`}
            className="inline-flex min-h-touch items-center gap-1.5 text-xs font-semibold text-white/80 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            {t("booking.backToProfile")}
          </Link>
          <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <Avatar
                name={p.fullName}
                src={assetUrl(p.photoUrl)}
                size={56}
                className="shrink-0 ring-2 ring-white/25"
              />
              <div className="min-w-0">
                <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  {followUp ? t("booking.followUp") : t("booking.title")}
                </h1>
                <p className="mt-0.5 text-sm text-white/80">
                  {fullName} · {t(`types.${p.type}`)}
                </p>
                {flow.facility && (
                  <p className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-[#7AD3C8]">
                    <Building2 className="h-3.5 w-3.5" aria-hidden />
                    {t("booking.atFacility", { name: flow.facility.name })}
                  </p>
                )}
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-2 self-start rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-xs font-semibold text-white sm:self-center">
              <CalendarDays className="h-3.5 w-3.5 text-[#7AD3C8]" aria-hidden />
              <span>
                {step + 1} / {steps.length} · {steps[step]}
              </span>
            </span>
          </div>
        </div>
      </section>

      <div className={`py-7 sm:py-8 ${FULL_WIDTH}`}>
        {/* Top stepper bar */}
        <div className="mb-6 border border-line bg-surface p-4 shadow-soft sm:px-6">
          <Stepper
            label={t("booking.title")}
            steps={steps}
            current={step}
            canSelect={(i) => i < step}
            onSelect={(i) => setStep(i)}
          />
        </div>

        {/* 2-column step workspace + live summary sidebar. minmax(0, …) and min-w-0 keep wide content
            (the scrolling day strip) inside the card; without them the column grows and the page gets
            wider than a phone screen. */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_360px]">
          <div className="min-w-0 border border-line border-t-4 border-t-teal bg-surface shadow-soft">
            <div className="flex items-center gap-3 border-b border-line bg-page/60 px-6 py-4">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal text-xs font-bold text-white">
                {step + 1}
              </span>
              <h2 className="text-lg font-bold text-navy">
                {step === 0
                  ? t("booking.chooseType")
                  : step === 1
                    ? t("booking.chooseTime")
                    : t("booking.review")}
              </h2>
            </div>

            <div className="space-y-6 p-5 sm:p-6">
              {step === 0 && (
                <>
                  <RadioGroup
                    layout="cards"
                    aria-label={t("booking.chooseType")}
                    className="grid gap-3 sm:grid-cols-2 [&>button]:rounded-none"
                    value={sessionType ?? undefined}
                    onValueChange={(v) => {
                      const ds = p.fees.filter((f) => f.sessionType === v).map((f) => f.durationMinutes);
                      const len = ds.includes(duration ?? -1) ? duration : (ds[0] ?? null);
                      setParam({ type: v, len: len ? String(len) : null, start: null });
                    }}
                    options={flow.offered.map((s) => {
                      const min = Math.min(
                        ...p.fees
                          .filter((f) => f.sessionType === s)
                          .map((f) => (currency === "USD" ? f.priceUsd : f.priceEtb)),
                      );
                      return {
                        value: s,
                        label: `${t(`sessionTypes.${s}`)} · ${followUp ? t("common.free") : `${t("common.from")} ${fmtMoney(min, currency)}`}`,
                        description: t(`sessionTypeHints.${s}`),
                      };
                    })}
                  />

                  {(flow.durations.length > 1 ||
                    (p.acceptsAbroad && !followUp && !flow.facility?.isInternational)) && (
                    <div className="grid gap-5 border-t border-line pt-5 sm:grid-cols-2">
                      {flow.durations.length > 1 && (
                        <div>
                          <p className="hc-label">{t("booking.chooseDuration")}</p>
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {flow.durations.map((d) => {
                              const active = duration === d;
                              return (
                                <button
                                  key={d}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setParam({ len: String(d), start: null })}
                                  className={`min-h-touch rounded-full border px-4 text-sm font-medium transition-colors ${
                                    active
                                      ? "border-teal bg-teal text-on-teal"
                                      : "border-line-strong bg-surface text-ink hover:border-teal"
                                  }`}
                                >
                                  {t("common.minutes", { count: d })}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {p.acceptsAbroad && !followUp && !flow.facility?.isInternational && (
                        <div>
                          <p className="hc-label">{t("booking.payCurrency")}</p>
                          <div className="mt-1.5 inline-flex rounded-full border border-line-strong bg-page p-1">
                            {(["ETB", "USD"] as const).map((c) => {
                              const active = currency === c;
                              return (
                                <button
                                  key={c}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setSelection({ cur: c })}
                                  className={`min-h-[36px] rounded-full px-4 text-sm font-semibold transition-colors ${
                                    active ? "bg-teal text-on-teal" : "text-ink-muted hover:text-navy"
                                  }`}
                                >
                                  {c}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {step === 1 && (
                <SlotPicker
                  slots={flow.slots}
                  date={flow.date}
                  onDate={flow.setDate}
                  slot={slot}
                  onSlot={(s) => setSelection({ start: s })}
                />
              )}

              {step === 2 && slot && sessionType && duration && (
                <BookingDetailsFields
                  flow={flow}
                  currency={currency}
                  followUp={followUp}
                  setCurrency={(c) => setSelection({ cur: c })}
                />
              )}

              {/* Errors sit next to the button that caused them (WEB-07) */}
              <div ref={errorRef} aria-live="assertive">
                {flow.error && (
                  <Alert tone="danger" className="rounded-none">
                    {flow.error}
                  </Alert>
                )}
              </div>
            </div>

            {/* Footer step navigation */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-page/40 px-5 py-4 sm:px-6">
              <div>
                {step > 0 && (
                  <Button
                    variant="secondary"
                    size="lg"
                    className="rounded-full"
                    onClick={() => setStep(step - 1)}
                  >
                    {t("common.back")}
                  </Button>
                )}
              </div>
              <div className="flex flex-1 justify-end sm:flex-initial">
                {step === 0 && (
                  <Button
                    size="lg"
                    className="w-full rounded-full px-8 sm:w-auto"
                    disabled={!sessionType || !duration}
                    onClick={() => setStep(1)}
                  >
                    {t("common.continue")}
                  </Button>
                )}
                {step === 1 && (
                  <Button
                    size="lg"
                    className="w-full rounded-full px-8 sm:w-auto"
                    disabled={!slot}
                    onClick={() => setStep(2)}
                  >
                    {t("common.continue")}
                  </Button>
                )}
                {step === 2 && (
                  <Button
                    size="lg"
                    className="w-full rounded-full px-8 sm:w-auto"
                    loading={flow.paying}
                    onClick={() => void flow.pay()}
                  >
                    {flow.payButtonLabel}
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* Sticky Live Booking Summary Rail */}
          <aside className="border border-line bg-surface shadow-soft lg:sticky lg:top-24">
            <div className="bg-[#243E54] px-5 py-4 text-white dark:bg-[#162330]">
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#7AD3C8]">
                {t("booking.review")}
              </p>
              <p className="mt-1 truncate text-base font-bold text-white">{fullName}</p>
            </div>
            <dl className="divide-y divide-line text-sm">
              <Row
                label={t("booking.sessionType")}
                value={
                  sessionType && duration
                    ? `${t(`sessionTypes.${sessionType}`)} · ${t("common.minutes", { count: duration })}`
                    : "—"
                }
              />
              <Row
                label={t("booking.when")}
                value={slot ? <BookingTime startsAt={slot} /> : <span className="text-ink-muted">—</span>}
              />
              {(flow.sponsorCover > 0 || flow.discount > 0) && (
                <Row
                  label={flow.sponsorCover > 0 ? t("sponsor.covers") : t("sponsor.discount")}
                  value={
                    <span className="text-success">
                      −{fmtMoney(flow.sponsorCover || flow.discount, currency)}{" "}
                      <s className="ms-1 whitespace-nowrap text-ink-muted">
                        {fmtMoney(flow.basePrice, currency)}
                      </s>
                    </span>
                  }
                />
              )}
              <Row
                label={t("booking.price")}
                value={
                  <span className="text-lg font-bold tabular-nums text-navy">
                    {sessionType && duration
                      ? flow.price === 0
                        ? t("common.free")
                        : fmtMoney(flow.price, currency)
                      : "—"}
                  </span>
                }
              />
            </dl>
            {flow.price > 0 && (
              <div className="space-y-2 border-t border-line bg-page/60 px-5 py-4 text-xs text-ink-muted">
                <p className="flex items-start gap-2">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" aria-hidden />
                  <span>{t("booking.holdNotice")}</span>
                </p>
                <p className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" aria-hidden />
                  <span>
                    {t("payment.methods")} · {t("payment.discreet")}
                  </span>
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-5 py-3.5">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium text-navy">{value}</dd>
    </div>
  );
}
