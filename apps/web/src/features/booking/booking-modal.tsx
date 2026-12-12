// Quick 3-step Booking Modal designed for non-technical users.
// Shares data, pricing, and submission logic with BookingPage (/book/:slug) via useBookingFlow.
import { type SessionType, fmtMoney } from "@healconnect/shared";
import { Alert, Avatar, Button, Dialog, ErrorState, Spinner, sessionTypeIcons } from "@healconnect/ui";
import { ArrowLeft, ArrowRight, Building2, Check, CheckCircle2, Clock, ShieldCheck, X } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { assetUrl } from "../../lib/api";
import { useAuth } from "../auth/auth-context";
import { useAuthModal } from "../auth/auth-modal";
import { useCurrency } from "../discovery/useProCard";
import { BookingTime } from "./BookingTime";
import { SlotPicker } from "./SlotPicker";
import { BookingDetailsFields, useBookingFlow } from "./useBookingFlow";

export interface OpenBookingOptions {
  slug: string;
  start?: string | null;
  facilityId?: string | null;
  followUp?: boolean;
  initialType?: SessionType | null;
  initialDuration?: number | null;
  initialCurrency?: "ETB" | "USD";
}

interface BookingModalCtx {
  openBooking: (opts: OpenBookingOptions) => void;
  closeBooking: () => void;
}

const Ctx = React.createContext<BookingModalCtx | null>(null);

function buildBookingUrl(opts: OpenBookingOptions): string {
  const qs = new URLSearchParams();
  if (opts.start) qs.set("start", opts.start);
  if (opts.facilityId) qs.set("facility", opts.facilityId);
  if (opts.followUp) qs.set("followUp", "1");
  if (opts.initialType) qs.set("type", opts.initialType);
  if (opts.initialDuration) qs.set("len", String(opts.initialDuration));
  if (opts.initialCurrency) qs.set("cur", opts.initialCurrency);
  const query = qs.toString();
  return query ? `/book/${opts.slug}?${query}` : `/book/${opts.slug}`;
}

export function BookingModalProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { openLogin } = useAuthModal();
  const navigate = useNavigate();
  const [target, setTarget] = React.useState<OpenBookingOptions | null>(null);

  const openBooking = React.useCallback(
    (opts: OpenBookingOptions) => {
      if (!user) {
        openLogin({
          from: buildBookingUrl(opts),
          message: t("booking.signInToBook"),
        });
        return;
      }
      if (user.role !== "CLIENT") {
        navigate("/");
        return;
      }
      setTarget(opts);
    },
    [user, openLogin, navigate, t],
  );

  const closeBooking = React.useCallback(() => setTarget(null), []);

  return (
    <Ctx.Provider value={{ openBooking, closeBooking }}>
      {children}
      <Dialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) closeBooking();
        }}
        hideHeader
        title={t("booking.title")}
        closeLabel={t("common.close")}
        className="flex max-h-[90vh] flex-col overflow-hidden rounded-none p-0 sm:max-w-xl sm:rounded-none"
      >
        {target && (
          <BookingModalContent
            key={`${target.slug}-${target.start ?? ""}-${target.facilityId ?? ""}-${target.followUp ? "1" : "0"}-${target.initialType ?? ""}-${target.initialDuration ?? ""}-${target.initialCurrency ?? ""}`}
            opts={target}
            onClose={closeBooking}
          />
        )}
      </Dialog>
    </Ctx.Provider>
  );
}

export function useBookingModal() {
  const ctx = React.useContext(Ctx);
  if (!ctx) throw new Error("useBookingModal must be inside BookingModalProvider");
  return ctx;
}

function BookingModalContent({ opts, onClose }: { opts: OpenBookingOptions; onClose: () => void }) {
  const { t } = useTranslation();
  const defaultCurrency = useCurrency();
  const followUp = !!opts.followUp;

  const [step, setStep] = React.useState(0);
  const [sessionType, setSessionType] = React.useState<SessionType | null>(opts.initialType ?? null);
  const [duration, setDuration] = React.useState<number | null>(opts.initialDuration ?? null);
  const [slot, setSlot] = React.useState<string | null>(opts.start ?? null);
  const [currency, setCurrency] = React.useState<"ETB" | "USD">(opts.initialCurrency ?? defaultCurrency);

  const setSelection = React.useCallback(
    (patch: {
      type?: SessionType | null;
      len?: number | null;
      start?: string | null;
      cur?: "ETB" | "USD";
      step?: number;
    }) => {
      if (patch.type !== undefined) setSessionType(patch.type);
      if (patch.len !== undefined) setDuration(patch.len);
      if (patch.start !== undefined) setSlot(patch.start);
      if (patch.cur !== undefined) setCurrency(patch.cur);
      if (patch.step !== undefined) setStep(patch.step);
    },
    [],
  );

  const flow = useBookingFlow({
    slug: opts.slug,
    facilityId: opts.facilityId,
    followUp,
    sessionType,
    duration,
    slot,
    currency,
    setSelection,
    onSuccessClose: onClose,
  });

  const errorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (flow.error) errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [flow.error]);

  const p = flow.p;
  const fullName = p ? [p.title, p.fullName].filter(Boolean).join(" ") : "";
  const steps = [t("booking.stepType"), t("booking.stepTime"), t("booking.stepReview")];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Dark slate-navy header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#243E54] px-5 py-4 text-white dark:bg-[#162330]">
        {p ? (
          <div className="flex min-w-0 items-center gap-3">
            <Avatar
              name={p.fullName}
              src={assetUrl(p.photoUrl)}
              size={44}
              className="shrink-0 ring-2 ring-white/20"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#7AD3C8]">
                {followUp ? t("booking.followUp") : t("booking.title")}
              </p>
              <h2 className="truncate text-base font-bold text-white">
                {fullName} · <span className="font-normal text-white/75">{t(`types.${p.type}`)}</span>
              </h2>
              {flow.facility && (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-white/80">
                  <Building2 className="h-3.5 w-3.5 text-[#7AD3C8]" aria-hidden />
                  {t("booking.atFacility", { name: flow.facility.name })}
                </p>
              )}
            </div>
          </div>
        ) : (
          <h2 className="text-base font-bold text-white">
            {followUp ? t("booking.followUp") : t("booking.title")}
          </h2>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {flow.pro.isError ? (
        <div className="p-6">
          <ErrorState
            headingLevel={3}
            title={t("common.errorTitle")}
            description={t("common.errorBody")}
            retryLabel={t("common.retry")}
            onRetry={() => void flow.pro.refetch()}
          />
        </div>
      ) : !p || !flow.user ? (
        <div className="py-16">
          <Spinner label={t("common.loading")} />
        </div>
      ) : (
        <>
          {/* Compact clickable 3-step indicator */}
          <nav
            aria-label={t("booking.title")}
            className="shrink-0 border-b border-line bg-page/60 px-5 py-2.5"
          >
            <ol className="grid grid-cols-3 gap-2">
              {steps.map((label, idx) => {
                const active = idx === step;
                const done = idx < step;
                const clickable =
                  idx < step ||
                  (idx === 1 && !!sessionType && !!duration) ||
                  (idx === 2 && !!slot && !!sessionType && !!duration);
                return (
                  <li key={label}>
                    <button
                      type="button"
                      disabled={!clickable}
                      aria-current={active ? "step" : undefined}
                      onClick={() => clickable && setStep(idx)}
                      className={`flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs transition-colors ${
                        active
                          ? "bg-surface font-bold text-navy shadow-soft"
                          : done
                            ? "font-semibold text-teal-dark hover:bg-surface/70"
                            : "cursor-default text-ink-muted"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          active
                            ? "bg-teal text-white"
                            : done
                              ? "bg-teal-soft text-teal-dark"
                              : "border border-line-strong text-ink-muted"
                        }`}
                      >
                        {done ? <Check className="h-3 w-3" aria-hidden /> : idx + 1}
                      </span>
                      <span className="truncate">{label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          {/* Active step workspace */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-page/25 p-5">
            {step === 0 && (
              <div className="space-y-4 border border-line border-t-2 border-t-teal bg-surface p-4 shadow-soft">
                <h3 className="text-base font-bold text-navy">{t("booking.chooseType")}</h3>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {flow.offered.map((s) => {
                    const Icon = sessionTypeIcons[s];
                    const active = sessionType === s;
                    const min = Math.min(
                      ...p.fees
                        .filter((f) => f.sessionType === s)
                        .map((f) => (currency === "USD" ? f.priceUsd : f.priceEtb)),
                    );
                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          const ds = p.fees.filter((f) => f.sessionType === s).map((f) => f.durationMinutes);
                          const len = ds.includes(duration ?? -1) ? duration : (ds[0] ?? null);
                          setSelection({ type: s, len: len ?? null, start: null });
                        }}
                        className={`flex min-h-touch items-start gap-3 border p-3.5 text-left transition-colors ${
                          active
                            ? "border-teal bg-teal-soft/65"
                            : "border-line bg-page/30 hover:border-teal/50"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm ${
                            active ? "bg-teal text-white" : "bg-teal-soft text-teal-dark"
                          }`}
                        >
                          <Icon className="h-4 w-4" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="font-bold text-navy">{t(`sessionTypes.${s}`)}</span>
                            <span className="shrink-0 text-xs font-semibold text-teal-dark">
                              {followUp ? t("common.free") : `${t("common.from")} ${fmtMoney(min, currency)}`}
                            </span>
                          </span>
                          <span className="mt-0.5 block text-xs text-ink-muted">
                            {t(`sessionTypeHints.${s}`)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {(flow.durations.length > 1 ||
                  (p.acceptsAbroad && !followUp && !flow.facility?.isInternational)) && (
                  <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
                    {flow.durations.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-ink-muted">
                          {t("booking.chooseDuration")}
                        </span>
                        {flow.durations.map((d) => (
                          <button
                            key={d}
                            type="button"
                            aria-pressed={duration === d}
                            onClick={() => setSelection({ len: d, start: null })}
                            className={`min-h-[38px] rounded-full border px-4 text-xs font-semibold transition-colors ${
                              duration === d
                                ? "border-teal bg-teal text-on-teal"
                                : "border-line-strong bg-surface text-ink hover:border-teal"
                            }`}
                          >
                            {t("common.minutes", { count: d })}
                          </button>
                        ))}
                      </div>
                    )}

                    {p.acceptsAbroad && !followUp && !flow.facility?.isInternational && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-ink-muted">
                          {t("booking.payCurrency")}
                        </span>
                        <div className="inline-flex rounded-full border border-line-strong bg-page p-0.5">
                          {(["ETB", "USD"] as const).map((c) => (
                            <button
                              key={c}
                              type="button"
                              aria-pressed={currency === c}
                              onClick={() => setCurrency(c)}
                              className={`rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                                currency === c ? "bg-teal text-on-teal" : "text-ink-muted hover:text-navy"
                              }`}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {step === 1 && (
              <div className="space-y-4 border border-line border-t-2 border-t-teal bg-surface p-4 shadow-soft">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-bold text-navy">{t("booking.chooseTime")}</h3>
                  {slot && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-3 py-1 text-xs font-semibold text-teal-dark">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                      <BookingTime startsAt={slot} />
                    </span>
                  )}
                </div>

                <SlotPicker
                  slots={flow.slots}
                  date={flow.date}
                  onDate={flow.setDate}
                  slot={slot}
                  onSlot={setSlot}
                />
              </div>
            )}

            {step === 2 && slot && sessionType && duration && (
              <div className="space-y-4">
                {/* Concise selected booking summary card */}
                <div className="border border-line border-t-2 border-t-teal bg-surface p-4 shadow-soft">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-navy">
                    {t("booking.review")}
                  </h3>
                  <dl className="mt-3 divide-y divide-line border border-line bg-page/30 text-sm">
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <dt className="text-ink-muted">{t("booking.sessionType")}</dt>
                      <dd className="font-semibold text-navy">
                        {t(`sessionTypes.${sessionType}`)} · {t("common.minutes", { count: duration })}
                      </dd>
                    </div>
                    <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <dt className="text-ink-muted">{t("booking.when")}</dt>
                      <dd className="text-right font-semibold text-navy">
                        <BookingTime startsAt={slot} />
                      </dd>
                    </div>
                    {(flow.sponsorCover > 0 || flow.discount > 0) && (
                      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <dt className="text-ink-muted">
                          {flow.sponsorCover > 0 ? t("sponsor.covers") : t("sponsor.discount")}
                        </dt>
                        <dd className="font-semibold text-success">
                          −{fmtMoney(flow.sponsorCover || flow.discount, currency)}{" "}
                          <s className="ms-1 text-ink-muted">{fmtMoney(flow.basePrice, currency)}</s>
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <dt className="text-ink-muted">{t("booking.price")}</dt>
                      <dd className="text-base font-bold tabular-nums text-navy">
                        {flow.price === 0 ? t("common.free") : fmtMoney(flow.price, currency)}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Important details & optional preferences */}
                <div className="border border-line bg-surface p-4 shadow-soft">
                  <BookingDetailsFields
                    flow={flow}
                    currency={currency}
                    followUp={followUp}
                    setCurrency={setCurrency}
                    compact
                  />
                  {flow.price > 0 && (
                    <p className="mt-3 flex items-center gap-1.5 border-t border-line pt-3 text-xs text-ink-muted">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-teal" aria-hidden />
                      <span>
                        {t("payment.methods")} · {t("payment.discreet")}
                      </span>
                    </p>
                  )}
                </div>
              </div>
            )}

            <div ref={errorRef} aria-live="assertive">
              {flow.error && (
                <Alert tone="danger" className="rounded-none">
                  {flow.error}
                </Alert>
              )}
            </div>
          </div>

          {/* Modal step & payment footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3.5">
            <div>
              {step > 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  className="whitespace-nowrap rounded-full"
                  onClick={() => setStep(step - 1)}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden />
                  {t("common.back")}
                </Button>
              ) : (
                <div className="min-w-0">
                  <span className="text-base font-bold tabular-nums text-navy">
                    {sessionType && duration
                      ? flow.price === 0
                        ? t("common.free")
                        : fmtMoney(flow.price, currency)
                      : "—"}
                  </span>
                  {flow.price > 0 && (
                    <p className="flex items-center gap-1 text-[11px] text-ink-muted">
                      <Clock className="h-3 w-3 shrink-0 text-teal" aria-hidden />
                      <span>{t("booking.holdNotice")}</span>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              {step === 0 && (
                <Button
                  type="button"
                  size="lg"
                  className="whitespace-nowrap rounded-full px-7"
                  disabled={!sessionType || !duration}
                  onClick={() => setStep(1)}
                >
                  {t("common.continue")}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Button>
              )}

              {step === 1 && (
                <Button
                  type="button"
                  size="lg"
                  className="whitespace-nowrap rounded-full px-7"
                  disabled={!slot}
                  onClick={() => setStep(2)}
                >
                  {t("common.continue")}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Button>
              )}

              {step === 2 && (
                <Button
                  type="button"
                  size="lg"
                  className="whitespace-nowrap rounded-full px-7"
                  disabled={!slot || !sessionType || !duration}
                  loading={flow.paying}
                  onClick={() => void flow.pay()}
                >
                  {flow.payButtonLabel}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
