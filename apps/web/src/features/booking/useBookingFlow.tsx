// Shared booking flow state, pricing, discount checks, submission, and form field groups
// shared by BookingModal (1-screen quick modal) and BookingPage (/book/:slug route).
import {
  type BookingDto,
  type PaymentStartDto,
  type ProfessionalProfileDto,
  SESSION_TYPES,
  type SessionType,
  fmtMoney,
} from "@healconnect/shared";
import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useAuth } from "../auth/auth-context";
import { useCurrency } from "../discovery/useProCard";
import { useSlotDays } from "./useSlots";

export interface BookingHookOptions {
  slug: string | undefined;
  facilityId?: string | null;
  followUp?: boolean;
  sessionType: SessionType | null;
  duration: number | null;
  slot: string | null;
  currency: "ETB" | "USD";
  setSelection: (patch: {
    type?: SessionType | null;
    len?: number | null;
    start?: string | null;
    cur?: "ETB" | "USD";
    step?: number;
  }) => void;
  onSuccessClose?: () => void;
}

export function useBookingFlow({
  slug,
  facilityId,
  followUp = false,
  sessionType,
  duration,
  slot,
  currency,
  setSelection,
  onSuccessClose,
}: BookingHookOptions) {
  const { t, i18n } = useTranslation();
  const { user, ready } = useAuth();
  const navigate = useNavigate();

  const pro = useQuery({
    queryKey: ["professional", slug, i18n.language],
    queryFn: () => api.get<ProfessionalProfileDto>(`/professionals/${slug}`),
    enabled: !!slug,
  });
  const family = useQuery({
    queryKey: ["family"],
    queryFn: () => api.get<{ id: string; name: string }[]>("/me/family"),
    enabled: user?.role === "CLIENT",
  });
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

  const [date, setDate] = React.useState<string | null>(null);
  const [forWhom, setForWhom] = React.useState("me");
  const [shareName, setShareName] = React.useState(!!user?.client?.shareRealNameByDefault);
  const [note, setNote] = React.useState("");
  const [secondOpinion, setSecondOpinion] = React.useState(false);
  const [sponsorshipId, setSponsorshipId] = React.useState("");
  const [codeInput, setCodeInput] = React.useState("");
  const [applied, setApplied] = React.useState<{ code: string; discount: number } | null>(null);
  const [codeError, setCodeError] = React.useState<string>();
  const [error, setError] = React.useState<string>();
  const [paying, setPaying] = React.useState(false);

  // Clear applied code when price inputs change (WEB-09)
  React.useEffect(() => {
    setApplied(null);
    setCodeError(undefined);
  }, [sessionType, duration, currency]);

  const p = pro.data;
  const facility = p?.facilities.find((f) => f.id === facilityId);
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
    const f =
      fees.find(
        (x) =>
          x.sessionType === (facility && !facility.isInternational ? "IN_PERSON" : "VIDEO") &&
          x.durationMinutes === 50,
      ) ?? fees[0];
    if (f) setSelection({ type: f.sessionType, len: f.durationMinutes });
  }, [p, sessionType, fees, facility, setSelection]);

  React.useEffect(() => {
    if (facility?.isInternational) {
      if (currency !== "USD") setSelection({ cur: "USD" });
    } else if (p && !p.acceptsAbroad && currency === "USD") {
      setSelection({ cur: "ETB" });
    }
  }, [p, currency, facility, setSelection]);

  const slots = useSlotDays(p?.id, duration ?? 50, facility?.id);
  React.useEffect(() => {
    if (!date && slots.days.length) {
      setDate(
        (slot && slots.days.find((d) => d.slots.some((s) => s.startsAt === slot))?.date) ||
          slots.days.find((d) => d.slots.length)?.date ||
          slots.days[0]!.date,
      );
    }
  }, [slots.days, date, slot]);

  const offered = SESSION_TYPES.filter((s) => fees.some((f) => f.sessionType === s));
  const durations = fees.filter((f) => f.sessionType === sessionType).map((f) => f.durationMinutes);
  const fee = p?.fees.find((f) => f.sessionType === sessionType && f.durationMinutes === duration);
  const basePrice = followUp ? 0 : fee ? (currency === "USD" ? fee.priceUsd : fee.priceEtb) : 0;
  const canUseSpecial = !followUp && !facility && !secondOpinion && basePrice > 0;
  const eligible = (sponsorships.data ?? []).filter(
    (x) =>
      x.status === "APPROVED" &&
      x.active &&
      x.sessionsUsed < x.maxSessions &&
      !!p &&
      x.professionalIds.includes(p.id),
  );
  const sponsorship =
    canUseSpecial && currency === "ETB" ? eligible.find((x) => x.id === sponsorshipId) : undefined;
  const sponsorCover = sponsorship ? Math.round((basePrice * sponsorship.subsidyPercent) / 100) : 0;
  const discount = canUseSpecial && !sponsorship && applied ? applied.discount : 0;
  const price = Math.max(0, basePrice - sponsorCover - discount);

  const applyCode = async () => {
    if (!p) return;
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

  const pay = async () => {
    if (!p || !slot || !sessionType || !duration) return;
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
        onSuccessClose?.();
        navigate(`/bookings/${b.id}/confirmed`, { replace: true });
        return;
      }
      const start = await api.post<PaymentStartDto>("/payments/start", { bookingId: b.id });
      if (start.checkoutUrl) window.location.assign(start.checkoutUrl);
      else if (start.status === "SUCCESSFUL") {
        onSuccessClose?.();
        navigate(`/bookings/${b.id}/confirmed`, { replace: true });
      }
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "SLOT_TAKEN" || code === "SLOT_UNAVAILABLE") {
        setError(t("booking.slotTaken"));
        setSelection({ start: null, step: 1 });
        void slots.refetch();
      } else {
        setError(apiErrorMessage(t, e));
      }
    } finally {
      setPaying(false);
    }
  };

  const payButtonLabel =
    price === 0
      ? sponsorCover > 0
        ? t("sponsor.confirmSponsored")
        : followUp
          ? t("booking.confirmFree")
          : t("booking.confirmBooking")
      : t("booking.pay", { amount: fmtMoney(price, currency) });

  return {
    user,
    ready,
    pro,
    p,
    facility,
    family: family.data ?? [],
    fees,
    offered,
    durations,
    slots,
    date,
    setDate,
    forWhom,
    setForWhom,
    shareName,
    setShareName,
    note,
    setNote,
    secondOpinion,
    setSecondOpinion,
    sponsorshipId,
    setSponsorshipId,
    codeInput,
    setCodeInput,
    applied,
    setApplied,
    codeError,
    eligible,
    canUseSpecial,
    sponsorship,
    sponsorCover,
    discount,
    basePrice,
    price,
    error,
    paying,
    applyCode,
    pay,
    payButtonLabel,
  };
}

export function useDefaultBookingCurrency(initial?: "ETB" | "USD") {
  const fallback = useCurrency();
  return initial ?? fallback;
}

/** Shared client preferences & optional extras panel used by both BookingModal and BookingPage. */
export function BookingDetailsFields({
  flow,
  currency,
  followUp,
  setCurrency,
  compact = false,
}: {
  flow: ReturnType<typeof useBookingFlow>;
  currency: "ETB" | "USD";
  followUp: boolean;
  setCurrency: (c: "ETB" | "USD") => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const { p, facility, user, family, eligible, canUseSpecial, sponsorship } = flow;
  if (!p || !user) return null;

  const hasExtras =
    (canUseSpecial && !sponsorship) || (!followUp && !facility && !sponsorship && flow.discount === 0);

  return (
    <div className="space-y-4">
      <Field label={t("booking.note")} optionalLabel={t("common.optional")}>
        <Textarea
          rows={compact ? 2 : 3}
          maxLength={500}
          placeholder={t("booking.notePlaceholder")}
          value={flow.note}
          onChange={(e) => flow.setNote(e.target.value)}
        />
      </Field>

      {user.client?.fullName && (
        <Checkbox
          checked={flow.shareName}
          onCheckedChange={(v) => flow.setShareName(v === true)}
          label={t("booking.shareRealName")}
        />
      )}

      {family.length > 0 && (
        <Field label={t("booking.forWhom")}>
          <Select value={flow.forWhom} onChange={(e) => flow.setForWhom(e.target.value)}>
            <option value="me">{t("booking.forMe")}</option>
            {family.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </Field>
      )}

      {canUseSpecial && eligible.length > 0 && (
        <Field
          label={t("sponsor.useSponsorship")}
          hint={currency !== "ETB" ? t("sponsor.etbOnly") : undefined}
        >
          <Select
            value={flow.sponsorshipId}
            onChange={(e) => {
              flow.setSponsorshipId(e.target.value);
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

      {facility?.isInternational && (
        <Alert tone="info" className="rounded-none border-l-4 border-l-teal">
          {t("booking.intlSecondOpinion")}{" "}
          <Link
            className="font-medium text-teal underline"
            to={`/documents?share=${p.id}`}
            onClick={() => undefined}
          >
            {t("booking.shareDocsNow")}
          </Link>
        </Alert>
      )}

      {hasExtras && (
        <details
          className="border border-line bg-page/40 px-4 py-3 text-sm"
          open={!!flow.applied || flow.secondOpinion}
        >
          <summary className="cursor-pointer select-none font-semibold text-navy hover:text-teal">
            {t("sponsor.code")}
          </summary>
          <div className="mt-3 space-y-4">
            {canUseSpecial && !sponsorship && (
              <Field label={t("sponsor.code")} error={flow.codeError}>
                <div className="flex gap-2">
                  <Input
                    value={flow.codeInput}
                    onChange={(e) => {
                      flow.setCodeInput(e.target.value);
                      flow.setApplied(null);
                    }}
                    autoCapitalize="characters"
                    autoComplete="off"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    className="rounded-full px-4"
                    disabled={flow.codeInput.trim().length < 3}
                    onClick={() => void flow.applyCode()}
                  >
                    {flow.applied ? t("sponsor.applied") : t("sponsor.applyCode")}
                  </Button>
                </div>
              </Field>
            )}

            {!followUp && !facility && !sponsorship && flow.discount === 0 && (
              <div>
                <Checkbox
                  checked={flow.secondOpinion}
                  onCheckedChange={(v) => flow.setSecondOpinion(v === true)}
                  label={t("docs.secondOpinion")}
                />
                <p className="ms-8 text-xs text-ink-muted">{t("docs.secondOpinionHint")}</p>
              </div>
            )}
          </div>
        </details>
      )}

      <Alert
        tone="info"
        icon={Info}
        title={t("booking.policyTitle")}
        className="rounded-none border-l-4 border-l-teal"
      >
        {t("booking.policyBody")}
      </Alert>

      {!p.instantBooking && !followUp && (
        <Alert tone="warning" className="rounded-none border-l-4 border-l-warning">
          {t("booking.pendingAccept")}
        </Alert>
      )}
    </div>
  );
}
