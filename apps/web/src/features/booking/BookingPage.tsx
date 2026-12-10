// Prompt 7: booking flow in 4 screens max: session -> time -> review -> pay.
// The slot is held for 15 minutes when the client presses Pay (the booking is created at that moment).
import {
  type BookingDto,
  type PaymentStartDto,
  type ProfessionalProfileDto,
  SESSION_TYPES,
  type SessionType,
  dualTime,
  formatEthiopian,
  formatMoney,
} from "@healconnect/shared";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Checkbox,
  ErrorState,
  Field,
  Input,
  RadioGroup,
  Select,
  Skeleton,
  Spinner,
  Stepper,
  Textarea,
  TimeSlotPicker,
} from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { Building2, Clock, Info, ShieldCheck } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useAuth } from "../auth/auth-context";
import { useCurrency } from "../discovery/useProCard";
import { clientTimezone, isAbroad, useSlotDays } from "./useSlots";

export default function BookingPage() {
  const { slug } = useParams();
  const { t, i18n } = useTranslation();
  const { user, ready } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const defaultCurrency = useCurrency();
  const followUp = params.get("followUp") === "1";

  const pro = useQuery({
    queryKey: ["professional", slug, i18n.language],
    queryFn: () => api.get<ProfessionalProfileDto>(`/professionals/${slug}`),
  });
  const family = useQuery({
    queryKey: ["family"],
    queryFn: () => api.get<{ id: string; name: string }[]>("/me/family"),
    enabled: user?.role === "CLIENT",
  });

  const [step, setStep] = React.useState(0);
  const [sessionType, setSessionType] = React.useState<SessionType | null>(null);
  const [duration, setDuration] = React.useState<number | null>(null);
  const [date, setDate] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(params.get("start"));
  const [currency, setCurrency] = React.useState<"ETB" | "USD">(defaultCurrency);
  const [forWhom, setForWhom] = React.useState("me");
  const [shareName, setShareName] = React.useState(!!user?.client?.shareRealNameByDefault);
  const [note, setNote] = React.useState("");
  const [secondOpinion, setSecondOpinion] = React.useState(false);
  // Prompt 20: sponsored sessions and discount codes
  const [sponsorshipId, setSponsorshipId] = React.useState("");
  const [codeInput, setCodeInput] = React.useState("");
  const [applied, setApplied] = React.useState<{ code: string; discount: number } | null>(null);
  const [codeError, setCodeError] = React.useState<string>();
  const sponsorships = useQuery({
    queryKey: ["my-sponsorships"],
    queryFn: () =>
      api.get<
        {
          id: string;
          status: string;
          active: boolean;
          programName: string;
          subsidyPercent: number;
          sessionsUsed: number;
          maxSessions: number;
          professionalIds: string[];
        }[]
      >("/me/sponsorships"),
    enabled: user?.role === "CLIENT",
  });
  const [error, setError] = React.useState<string>();
  const [paying, setPaying] = React.useState(false);

  const p = pro.data;
  // Booking at a partner facility (FR-23): ?facility=<id>
  const facility = p?.facilities.find((f) => f.id === params.get("facility"));
  const allowedTypes = React.useMemo<SessionType[] | null>(
    () =>
      facility
        ? facility.isInternational
          ? ["VIDEO", "VOICE", "CHAT"]
          : ["IN_PERSON", ...(facility.offersVideoFollowUp ? (["VIDEO", "VOICE"] as const) : [])]
        : null,
    [facility],
  );
  const fees = React.useMemo(
    () => (p ? p.fees.filter((f) => !allowedTypes || allowedTypes.includes(f.sessionType)) : []),
    [p, allowedTypes],
  );
  React.useEffect(() => {
    if (!p || sessionType) return;
    // Pick sensible defaults: video 50 min if offered, else the first fee
    const f =
      fees.find(
        (x) =>
          x.sessionType === (facility && !facility.isInternational ? "IN_PERSON" : "VIDEO") &&
          x.durationMinutes === 50,
      ) ?? fees[0];
    if (f) {
      setSessionType(f.sessionType);
      setDuration(f.durationMinutes);
    }
  }, [p, sessionType, fees, facility]);
  React.useEffect(() => {
    // International partners are paid in USD
    if (facility?.isInternational) {
      if (currency !== "USD") setCurrency("USD");
      // CON-06: paying in USD means living abroad, which this professional does not accept. Clients abroad
      // can still pay in ETB (for example through family in Ethiopia).
    } else if (p && !p.acceptsAbroad && currency === "USD") setCurrency("ETB");
  }, [p, currency, facility]);

  const slots = useSlotDays(p?.id, duration ?? 50, facility?.id);
  React.useEffect(() => {
    if (!date && slots.days.length)
      setDate(
        (slot && slots.days.find((d) => d.slots.some((s) => s.startsAt === slot))?.date) ||
          slots.days.find((d) => d.slots.length)?.date ||
          slots.days[0]!.date,
      );
  }, [slots.days, date, slot]);

  if (ready && !user)
    return <Navigate to={`/login?from=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (user && user.role !== "CLIENT") return <Navigate to="/" replace />;
  if (pro.isError)
    return (
      <ErrorState
        title={t("common.errorTitle")}
        retryLabel={t("common.retry")}
        onRetry={() => pro.refetch()}
      />
    );
  if (!p || !user) return <Spinner label={t("common.loading")} className="py-24" />;

  const offered = SESSION_TYPES.filter((s) => fees.some((f) => f.sessionType === s));
  const durations = fees.filter((f) => f.sessionType === sessionType).map((f) => f.durationMinutes);
  const fee = p.fees.find((f) => f.sessionType === sessionType && f.durationMinutes === duration);
  const basePrice = followUp ? 0 : fee ? (currency === "USD" ? fee.priceUsd : fee.priceEtb) : 0;
  const canUseSpecial = !followUp && !facility && !secondOpinion && basePrice > 0;
  const eligible = (sponsorships.data ?? []).filter(
    (x) =>
      x.status === "APPROVED" &&
      x.active &&
      x.sessionsUsed < x.maxSessions &&
      x.professionalIds.includes(p.id),
  );
  const sponsorship =
    canUseSpecial && currency === "ETB" ? eligible.find((x) => x.id === sponsorshipId) : undefined;
  const sponsorCover = sponsorship ? Math.round((basePrice * sponsorship.subsidyPercent) / 100) : 0;
  const discount = canUseSpecial && !sponsorship && applied ? applied.discount : 0;
  const price = basePrice - sponsorCover - discount;
  const applyCode = async () => {
    setCodeError(undefined);
    try {
      const r = await api.post<{ code: string; discount: number }>("/discount-codes/check", {
        code: codeInput,
        professionalId: p.id,
        sessionType,
        durationMinutes: duration,
        currency,
      });
      setApplied({ code: r.code, discount: r.discount });
    } catch (e) {
      setApplied(null);
      setCodeError(apiErrorMessage(t, e));
    }
  };
  const tz = clientTimezone();
  const lng = i18n.language as "en" | "am" | "om";
  const steps = [t("booking.stepType"), t("booking.stepTime"), t("booking.stepReview"), t("booking.stepPay")];

  const pay = async () => {
    if (!slot || !sessionType || !duration) return;
    setPaying(true);
    setError(undefined);
    try {
      const b = await api.post<BookingDto>("/bookings", {
        professionalId: p.id,
        sessionType,
        durationMinutes: duration,
        startsAt: slot,
        currency,
        familyMemberId: forWhom === "me" ? undefined : forWhom,
        shareRealName: shareName,
        isFollowUp: followUp,
        clientNote: note || undefined,
        secondOpinion: !followUp && !facility && secondOpinion,
        facilityId: facility?.id,
        sponsorshipId: sponsorship?.id,
        discountCode: discount > 0 ? applied?.code : undefined,
      });
      if (b.status !== "HELD") {
        navigate(`/bookings/${b.id}/confirmed`, { replace: true });
        return;
      }
      const start = await api.post<PaymentStartDto>("/payments/start", { bookingId: b.id });
      if (start.checkoutUrl) window.location.assign(start.checkoutUrl);
      // No checkout URL: the earlier checkout for this hold was already paid
      else if (start.status === "SUCCESSFUL") navigate(`/bookings/${b.id}/confirmed`, { replace: true });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "SLOT_TAKEN" || code === "SLOT_UNAVAILABLE") {
        setError(t("booking.slotTaken"));
        setSlot(null);
        setStep(1);
        void slots.refetch();
      } else setError(apiErrorMessage(t, e));
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="hc-container max-w-2xl py-6 sm:py-10">
      <div className="flex items-center gap-3">
        <Avatar name={p.fullName} src={p.photoUrl} size={48} />
        <div>
          <h1 className="text-xl font-bold text-navy">
            {followUp ? t("booking.followUp") : t("booking.title")}
          </h1>
          <p className="text-sm text-ink-muted">
            {[p.title, p.fullName].filter(Boolean).join(" ")} · {t(`types.${p.type}`)}
          </p>
          {facility && (
            <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-teal">
              <Building2 className="h-4 w-4" aria-hidden />
              {t("booking.atFacility", { name: facility.name })}
            </p>
          )}
        </div>
      </div>
      <div className="mt-6">
        <Stepper label={t("booking.title")} steps={steps} current={step} />
      </div>
      {error && (
        <Alert tone="danger" className="mt-4">
          {error}
        </Alert>
      )}

      <Card className="mt-6 space-y-5 sm:p-6">
        {step === 0 && (
          <>
            <h2 className="text-lg font-semibold text-navy">{t("booking.chooseType")}</h2>
            <RadioGroup
              layout="cards"
              aria-label={t("booking.chooseType")}
              value={sessionType ?? undefined}
              onValueChange={(v) => {
                setSessionType(v as SessionType);
                const ds = p.fees.filter((f) => f.sessionType === v).map((f) => f.durationMinutes);
                if (!ds.includes(duration ?? -1)) setDuration(ds[0] ?? null);
                setSlot(null);
              }}
              options={offered.map((s) => {
                const min = Math.min(
                  ...p.fees
                    .filter((f) => f.sessionType === s)
                    .map((f) => (currency === "USD" ? f.priceUsd : f.priceEtb)),
                );
                return {
                  value: s,
                  label: `${t(`sessionTypes.${s}`)} · ${followUp ? t("common.free") : `${t("common.from")} ${formatMoney(min, currency)}`}`,
                  description: t(`sessionTypeHints.${s}`),
                };
              })}
            />
            {durations.length > 1 && (
              <Field label={t("booking.chooseDuration")}>
                <Select
                  value={duration ?? ""}
                  onChange={(e) => (setDuration(Number(e.target.value)), setSlot(null))}
                >
                  {durations.map((d) => (
                    <option key={d} value={d}>
                      {t("common.minutes", { count: d })}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {p.acceptsAbroad && !followUp && !facility?.isInternational && (
              <Field label={t("booking.payCurrency")}>
                <Select value={currency} onChange={(e) => setCurrency(e.target.value as "ETB" | "USD")}>
                  <option value="ETB">ETB</option>
                  <option value="USD">USD</option>
                </Select>
              </Field>
            )}
          </>
        )}

        {step === 1 && (
          <>
            <h2 className="text-lg font-semibold text-navy">{t("booking.chooseTime")}</h2>
            {isAbroad() && (
              <p className="text-sm text-ink-muted">
                {t("common.yourTime")}: {tz}
              </p>
            )}
            {slots.isLoading ? (
              <Skeleton className="h-40" />
            ) : slots.days.every((d) => d.slots.length === 0) ? (
              <p className="rounded-card bg-page p-6 text-center text-ink-muted">
                {t("booking.noSlotsAtAll")}
              </p>
            ) : (
              <TimeSlotPicker
                label={t("booking.chooseTime")}
                days={slots.days}
                selectedDate={date}
                onSelectDate={setDate}
                selectedSlot={slot}
                onSelectSlot={setSlot}
                emptyLabel={t("booking.noSlots")}
              />
            )}
          </>
        )}

        {step === 2 && slot && sessionType && duration && (
          <>
            <h2 className="text-lg font-semibold text-navy">{t("booking.review")}</h2>
            <dl className="divide-y divide-line rounded-card border border-line">
              <Row
                label={t("booking.professional")}
                value={[p.title, p.fullName].filter(Boolean).join(" ")}
              />
              <Row
                label={t("booking.when")}
                value={
                  <>
                    <span className="block">{dualTime(slot, tz).local}</span>
                    {!dualTime(slot, tz).same && (
                      <span className="block text-sm text-ink-muted">
                        {t("common.addisTime")}: {dualTime(slot, tz).addis}
                      </span>
                    )}
                    <span className="block text-sm text-ink-muted" lang={lng}>
                      {formatEthiopian(new Date(slot), lng)}
                    </span>
                  </>
                }
              />
              <Row
                label={t("booking.sessionType")}
                value={`${t(`sessionTypes.${sessionType}`)} · ${t("common.minutes", { count: duration })}`}
              />
              <Row
                label={t("booking.price")}
                value={
                  <span className="text-lg font-bold">
                    {price === 0 ? t("common.free") : formatMoney(price, currency)}
                  </span>
                }
              />
              {(sponsorCover > 0 || discount > 0) && (
                <Row
                  label={sponsorCover > 0 ? t("sponsor.covers") : t("sponsor.discount")}
                  value={
                    <span className="text-success">
                      −{formatMoney(sponsorCover || discount, currency)}{" "}
                      <s className="ms-1 whitespace-nowrap text-ink-muted">
                        {formatMoney(basePrice, currency)}
                      </s>
                    </span>
                  }
                />
              )}
            </dl>
            {canUseSpecial && eligible.length > 0 && (
              <Field
                label={t("sponsor.useSponsorship")}
                hint={currency !== "ETB" ? t("sponsor.etbOnly") : undefined}
              >
                <Select
                  value={sponsorshipId}
                  onChange={(e) => {
                    setSponsorshipId(e.target.value);
                    if (e.target.value) setCurrency("ETB");
                  }}
                >
                  <option value="">{t("sponsor.noSponsorship")}</option>
                  {eligible.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.programName} · {t("sponsor.left", { count: x.maxSessions - x.sessionsUsed })}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {canUseSpecial && !sponsorship && (
              <Field label={t("sponsor.code")} error={codeError}>
                <div className="flex gap-2">
                  <Input
                    value={codeInput}
                    onChange={(e) => {
                      setCodeInput(e.target.value);
                      setApplied(null);
                    }}
                    autoCapitalize="characters"
                    autoComplete="off"
                  />
                  <Button
                    variant="secondary"
                    disabled={codeInput.trim().length < 3}
                    onClick={() => void applyCode()}
                  >
                    {applied ? t("sponsor.applied") : t("sponsor.applyCode")}
                  </Button>
                </div>
              </Field>
            )}
            {family.data && family.data.length > 0 && (
              <Field label={t("booking.forWhom")}>
                <Select value={forWhom} onChange={(e) => setForWhom(e.target.value)}>
                  <option value="me">{t("booking.forMe")}</option>
                  {family.data.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {user.client?.fullName && (
              <Checkbox
                checked={shareName}
                onCheckedChange={(v) => setShareName(v === true)}
                label={t("booking.shareRealName")}
              />
            )}
            {facility?.isInternational && (
              <Alert tone="info">
                {t("booking.intlSecondOpinion")}{" "}
                <Link className="font-medium text-teal underline" to={`/documents?share=${p.id}`}>
                  {t("booking.shareDocsNow")}
                </Link>
              </Alert>
            )}
            {!followUp && !facility && !sponsorship && discount === 0 && (
              <div>
                <Checkbox
                  checked={secondOpinion}
                  onCheckedChange={(v) => setSecondOpinion(v === true)}
                  label={t("docs.secondOpinion")}
                />
                <p className="ms-8 text-sm text-ink-muted">{t("docs.secondOpinionHint")}</p>
              </div>
            )}
            <Field label={t("booking.note")} optionalLabel={t("common.optional")}>
              <Textarea
                rows={3}
                maxLength={500}
                placeholder={t("booking.notePlaceholder")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <Alert tone="info" icon={Info} title={t("booking.policyTitle")}>
              {t("booking.policyBody")}
            </Alert>
            {!p.instantBooking && !followUp && (
              <p className="text-sm text-ink-muted">{t("booking.pendingAccept")}</p>
            )}
          </>
        )}
        {step === 3 && (
          <div className="py-6 text-center">
            <Spinner label={t("payment.processing")} />
          </div>
        )}
      </Card>

      <div className="mt-5 flex gap-3">
        {step > 0 && step < 3 && (
          <Button variant="secondary" size="lg" onClick={() => setStep(step - 1)}>
            {t("common.back")}
          </Button>
        )}
        {step === 0 && (
          <Button
            size="lg"
            className="flex-1"
            disabled={!sessionType || !duration}
            onClick={() => setStep(1)}
          >
            {t("common.continue")}
          </Button>
        )}
        {step === 1 && (
          <Button size="lg" className="flex-1" disabled={!slot} onClick={() => setStep(2)}>
            {t("common.continue")}
          </Button>
        )}
        {step === 2 && (
          <Button size="lg" className="flex-1" loading={paying} onClick={pay}>
            {price === 0
              ? sponsorCover > 0
                ? t("sponsor.confirmSponsored")
                : t("booking.confirmFree")
              : t("booking.pay", { amount: formatMoney(price, currency) })}
          </Button>
        )}
      </div>
      {step === 2 && price > 0 && (
        <div className="mt-4 space-y-1 text-center text-sm text-ink-muted">
          <p className="flex items-center justify-center gap-1.5">
            <Clock className="h-4 w-4" aria-hidden />
            {t("booking.holdNotice")}
          </p>
          <p className="flex items-center justify-center gap-1.5">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            {t("payment.methods")} · {t("payment.discreet")}
          </p>
        </div>
      )}
      <p className="mt-6 text-center">
        <Link to={`/professionals/${p.slug}`} className="text-sm text-teal hover:underline">
          {t("common.back")}
        </Link>
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium text-navy">{value}</dd>
    </div>
  );
}
