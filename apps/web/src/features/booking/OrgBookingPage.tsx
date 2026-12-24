// Stage O5: a client books an organization. They choose how and how long, pick a time from the organization's
// calendar, and pay the organization's price. A member is held for the time; the organization confirms who.
import {
  type BookingDto,
  type OrgFeeDto,
  type PaymentStartDto,
  type PublicOrgDto,
  fmtMoney,
} from "@healconnect/shared";
import { Alert, Button, Checkbox, ErrorState, Field, Skeleton, Textarea } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, Building2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { NotFoundPage } from "../../pages/NotFoundPage";
import { SlotPicker } from "./SlotPicker";
import { useSlotDays } from "./useSlots";

export default function OrgBookingPage() {
  const { slug } = useParams();
  const { t } = useTranslation();
  const f = useFormat();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = useQuery({
    queryKey: ["organization", slug],
    queryFn: () => api.get<PublicOrgDto>(`/organizations/${slug}`),
    retry: (n, e) => (e as { status?: number }).status !== 404 && n < 2,
  });
  const o = q.data;
  useSeo(o ? t("orgBooking.title", { name: o.name }) : t("orgPublic.listTitle"));

  const fees = o?.fees ?? [];
  const lengths = [...new Set(fees.map((x) => x.durationMinutes))].sort((a, b) => a - b);
  const wantLen = Number(params.get("len"));
  const len = lengths.includes(wantLen) ? wantLen : lengths.includes(50) ? 50 : (lengths[0] ?? 50);
  const kinds = fees.filter((x) => x.durationMinutes === len);
  const wantType = params.get("type");
  const fee: OrgFeeDto | undefined = kinds.find((x) => x.sessionType === wantType) ?? kinds[0];
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, v);
    setParams(next, { replace: true });
  };

  const slots = useSlotDays(undefined, len, undefined, o ? slug : undefined);
  const [date, setDate] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(params.get("start"));
  const [note, setNote] = React.useState("");
  const [shareName, setShareName] = React.useState(false);
  const [paying, setPaying] = React.useState(false);
  const [error, setError] = React.useState<string>();

  const pay = async () => {
    if (!fee || !slot) return;
    setPaying(true);
    setError(undefined);
    try {
      const b = await api.post<BookingDto>(`/organizations/${slug}/bookings`, {
        sessionType: fee.sessionType,
        durationMinutes: fee.durationMinutes,
        startsAt: slot,
        shareRealName: shareName,
        clientNote: note.trim() || undefined,
      });
      if (b.status !== "HELD") return navigate(`/bookings/${b.id}/confirmed`, { replace: true });
      const start = await api.post<PaymentStartDto>("/payments/start", { bookingId: b.id });
      if (start.checkoutUrl) window.location.assign(start.checkoutUrl);
      else if (start.status === "SUCCESSFUL") navigate(`/bookings/${b.id}/confirmed`, { replace: true });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "SLOT_TAKEN" || code === "SLOT_UNAVAILABLE") {
        setError(t("booking.slotTaken"));
        setSlot(null);
        void slots.refetch();
      } else setError(apiErrorMessage(t, e));
    } finally {
      setPaying(false);
    }
  };

  if (q.isError)
    return (q.error as { status?: number }).status === 404 ? (
      <NotFoundPage />
    ) : (
      <ErrorState
        headingLevel={1}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  if (!o)
    return (
      <div className="hc-container max-w-3xl space-y-4 py-8">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-64" />
      </div>
    );

  return (
    <div className="hc-container max-w-3xl py-8">
      <Link to={`/organizations/${o.slug}`} className="text-sm font-medium text-teal-dark underline">
        {o.name}
      </Link>
      <h1 className="mt-3 flex items-center gap-2 text-2xl font-bold text-navy">
        <Building2 className="h-6 w-6 text-teal" aria-hidden />
        {t("orgBooking.title", { name: o.name })}
      </h1>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-muted">
        <BadgeCheck className="h-4 w-4 text-teal" aria-hidden />
        {t("orgBooking.intro")}
      </p>

      <section className="mt-6 space-y-5 border border-line bg-surface p-5 shadow-soft">
        {lengths.length > 1 && (
          <div role="group" aria-label={t("orgPublic.length")} className="flex flex-wrap gap-1.5">
            {lengths.map((m) => (
              <Button
                key={m}
                size="sm"
                variant={m === len ? "primary" : "secondary"}
                aria-pressed={m === len}
                className="rounded-full"
                onClick={() => {
                  setSlot(null);
                  set({ len: String(m) });
                }}
              >
                {t("orgFees.minutes", { count: m })}
              </Button>
            ))}
          </div>
        )}
        <div role="group" aria-label={t("booking.sessionType")} className="flex flex-wrap gap-1.5">
          {kinds.map((k) => (
            <Button
              key={k.sessionType}
              size="sm"
              variant={k.sessionType === fee?.sessionType ? "primary" : "secondary"}
              aria-pressed={k.sessionType === fee?.sessionType}
              className="rounded-full"
              onClick={() => set({ type: k.sessionType })}
            >
              {t(`sessionTypes.${k.sessionType}`)} · {f.money(k.priceEtb, "ETB")}
            </Button>
          ))}
        </div>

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

        <Field label={t("booking.note")} optionalLabel={t("common.optional")}>
          <Textarea
            value={note}
            maxLength={500}
            rows={3}
            placeholder={t("orgBooking.notePlaceholder")}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
        <Checkbox
          checked={shareName}
          onCheckedChange={(v) => setShareName(v === true)}
          label={t("orgBooking.shareRealName")}
        />
        <Alert tone="info">{t("orgBooking.whoNote")}</Alert>
        {error && (
          <div role="alert">
            <Alert tone="danger">{error}</Alert>
          </div>
        )}
        <Button
          size="lg"
          className="w-full rounded-full"
          disabled={!fee || !slot}
          loading={paying}
          onClick={() => void pay()}
        >
          {fee
            ? t("booking.pay", { amount: fmtMoney(fee.priceEtb, "ETB") })
            : t("booking.pay", { amount: "" })}
        </Button>
        {slot && (
          <p className="text-center text-sm text-ink-muted">
            {f.day(slot)} · {f.time(slot)}
          </p>
        )}
      </section>
    </div>
  );
}
