// Professional portal pages: apply, dashboard, calendar (Prompt 6).
import { fmtMoney, professionalSignupSchema, type AuthResponse } from "@healconnect/shared";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  PhoneInput,
  Rating,
  Skeleton,
  StatusBadge,
  Switch,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarX, Plus, Star, Trash2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useAuth } from "../auth/auth-context";
import { AuthShell } from "../auth/AuthShell";
import { useProMe } from "./api";
import { ProBookingWhen } from "./ProBookingsEarnings";
import { useProBookingActions } from "./useProBookingActions";
import { WeeklyHoursEditor } from "./OnboardingPage";

// ---------- Apply ----------
export function ProApplyPage() {
  const { t } = useTranslation();
  const { setSession, user } = useAuth();
  const navigate = useNavigate();
  useSeo(t("pro.applyTitle"));
  const [f, setF] = React.useState({ fullName: "", email: "", phone: "+251", password: "", consent: false });
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);
  if (user?.role === "PROFESSIONAL") {
    navigate("/pro", { replace: true });
    return null;
  }
  return (
    <AuthShell
      title={t("pro.applyTitle")}
      subtitle={t("pro.applyBody")}
      footer={
        <>
          {t("auth.haveAccount")}{" "}
          <Link to="/login?from=/pro" className="font-semibold text-teal">
            {t("nav.login")}
          </Link>
        </>
      }
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          const parsed = professionalSignupSchema.safeParse({
            ...f,
            phone: f.phone.replace(/\s/g, ""),
            consent: f.consent || undefined,
          });
          if (!parsed.success) {
            const field = String(parsed.error.issues[0]?.path[0] ?? "");
            return setError(t(`validation.${field === "fullName" ? "required" : field}`));
          }
          setLoading(true);
          setError(undefined);
          try {
            setSession(await api.post<AuthResponse>("/auth/pro/signup", parsed.data));
            navigate("/pro/onboarding", { replace: true });
          } catch (err) {
            setError(apiErrorMessage(t, err));
          } finally {
            setLoading(false);
          }
        }}
      >
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label={t("account.name")}>
          <Input
            value={f.fullName}
            onChange={(e) => setF({ ...f, fullName: e.target.value })}
            autoComplete="name"
          />
        </Field>
        <Field label={t("auth.email")}>
          <Input
            type="email"
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
            autoComplete="email"
          />
        </Field>
        <Field label={t("auth.phone")} hint={t("auth.phoneHint")}>
          <PhoneInput value={f.phone} onValueChange={(v) => setF({ ...f, phone: v })} />
        </Field>
        <Field label={t("auth.password")} hint={t("auth.passwordHint")}>
          <Input
            type="password"
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
            autoComplete="new-password"
          />
        </Field>
        <Checkbox
          checked={f.consent}
          onCheckedChange={(v) => setF({ ...f, consent: v === true })}
          label={t("auth.consentAgree")}
        />
        <Button type="submit" block size="lg" loading={loading}>
          {t("pro.applySubmit")}
        </Button>
      </form>
    </AuthShell>
  );
}

// ---------- Dashboard ----------
interface DashBooking {
  id: string;
  startsAt: string;
  endsAt: string;
  sessionType: string;
  status: string;
  durationMinutes: number;
  clientName: string;
  acceptDeadline: string | null;
}
interface Dashboard {
  today: DashBooking[];
  upcoming: DashBooking[];
  earningsThisMonth: { ETB: number; USD: number };
  balance: { ETB: number; USD: number };
  latestReviews: { id: string; rating: number; text: string | null; createdAt: string }[];
  rating: { average: number; count: number };
  completeness: { percent: number; missing: string[] };
}

export function ProDashboardPage() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["pro-dashboard"],
    queryFn: () => api.get<Dashboard>("/pro/dashboard"),
    refetchInterval: 60_000,
  });
  if (q.isLoading)
    return (
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );
  const d = q.data;
  if (!d)
    return (
      <ErrorState
        headingLevel={1}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  return (
    <div className="space-y-6">
      <PageHeader title={t("pro.dashboard")} className="mb-0" />
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-sm text-ink-muted">{t("pro.earningsMonth")}</p>
          <p className="mt-1 text-2xl font-bold text-navy">{fmtMoney(d.earningsThisMonth.ETB, "ETB")}</p>
          {d.earningsThisMonth.USD > 0 && (
            <p className="text-ink-muted">+ {fmtMoney(d.earningsThisMonth.USD, "USD")}</p>
          )}
        </Card>
        <Card>
          <p className="text-sm text-ink-muted">{t("profile.reviews")}</p>
          <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-navy">
            <Star className="h-6 w-6 fill-rating text-rating" aria-hidden />
            {d.rating.average ? d.rating.average.toFixed(1) : "–"}
            <span className="text-base font-normal text-ink-muted">
              {t("common.reviews", { count: d.rating.count })}
            </span>
          </p>
        </Card>
        <Card>
          <p className="text-sm text-ink-muted">{t("pro.completeness")}</p>
          <p className="mt-1 text-2xl font-bold text-navy">{d.completeness.percent}%</p>
          <div className="mt-2 h-2 rounded-full bg-line">
            <div className="h-2 rounded-full bg-teal" style={{ width: `${d.completeness.percent}%` }} />
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="text-lg font-semibold text-navy">{t("pro.todaySessions")}</h2>
        {d.today.length === 0 ? (
          <p className="mt-2 text-ink-muted">{t("pro.noSessionsToday")}</p>
        ) : (
          <BookingRows rows={d.today} />
        )}
      </Card>
      <Card>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-navy">{t("pro.upcoming")}</h2>
          <Link to="/pro/bookings" className="text-sm font-semibold text-teal">
            {t("common.seeAll")}
          </Link>
        </div>
        {d.upcoming.length === 0 ? (
          <p className="mt-2 text-ink-muted">{t("bookings.emptyUpcoming")}</p>
        ) : (
          <BookingRows rows={d.upcoming} />
        )}
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-navy">{t("pro.latestReviews")}</h2>
        {d.latestReviews.length === 0 ? (
          <p className="mt-2 text-ink-muted">{t("profile.noReviews")}</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {d.latestReviews.map((r) => (
              <li key={r.id} className="py-3">
                <Rating value={r.rating} label={t("common.ratingLabel", { value: r.rating })} />
                {r.text && <p className="mt-1 text-ink">{r.text}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export function BookingRows({ rows }: { rows: DashBooking[] }) {
  const { t } = useTranslation();
  const actions = useProBookingActions();
  return (
    <>
      <ul className="mt-3 divide-y divide-line">
        {rows.map((b) => (
          <li key={b.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
            <ProBookingWhen
              startsAt={b.startsAt}
              clientName={b.clientName}
              sessionType={b.sessionType}
              durationMinutes={b.durationMinutes}
            />
            <div className="flex flex-wrap items-center gap-2">
              {b.status === "PENDING_ACCEPT" ? (
                <>
                  <Button
                    size="sm"
                    onClick={() => actions.accept.mutate(b.id)}
                    loading={actions.accept.isPending && actions.accept.variables === b.id}
                  >
                    {t("pro.accept")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => actions.ask("decline", { id: b.id, clientName: b.clientName })}
                  >
                    {t("pro.decline")}
                  </Button>
                </>
              ) : (
                <>
                  <StatusBadge family="booking" status={b.status} t={t} />
                  {["VIDEO", "VOICE", "CHAT"].includes(b.sessionType) && (
                    <Button asChild size="sm" variant="secondary">
                      <Link to={`/session/${b.id}`}>{t("session.startSession")}</Link>
                    </Button>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {actions.dialog}
    </>
  );
}

// ---------- Calendar ----------
export function ProCalendarPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const me = useProMe();
  const [hours, setHours] = React.useState<{ weekday: number; startTime: string; endTime: string }[] | null>(
    null,
  );
  React.useEffect(() => {
    if (me.data && !hours) setHours(me.data.weeklyHours);
  }, [me.data, hours]);
  const off = useQuery({
    queryKey: ["time-off"],
    queryFn: () =>
      api.get<{ id: string; startDate: string; endDate: string; reason: string | null }[]>("/pro/time-off"),
  });
  const [range, setRange] = React.useState({ startDate: "", endDate: "" });
  const saveHours = useMutation({
    mutationFn: () => api.put("/pro/availability", { weeklyHours: hours }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["pro-me"] });
      toast({ title: t("common.saved"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const addOff = useMutation({
    mutationFn: () => api.post("/pro/time-off", { ...range, endDate: range.endDate || range.startDate }),
    onSuccess: () => {
      setRange({ startDate: "", endDate: "" });
      void qc.invalidateQueries({ queryKey: ["time-off"] });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const delOff = useMutation({
    mutationFn: (id: string) => api.delete(`/pro/time-off/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["time-off"] }),
  });
  const mode = useMutation({
    mutationFn: (instantBooking: boolean) => api.put("/pro/settings/booking-mode", { instantBooking }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["pro-me"] }),
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy">{t("pro.calendar")}</h1>
      <Card>
        <h2 className="text-lg font-semibold text-navy">{t("pro.bookingMode")}</h2>
        <Switch
          checked={me.data?.instantBooking ?? true}
          onCheckedChange={(v) => mode.mutate(v)}
          label={t("pro.instant")}
          description={me.data?.instantBooking ? t("pro.instantHint") : t("pro.manualHint")}
        />
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-navy">{t("pro.weeklyHours")}</h2>
        <p className="text-sm text-ink-muted">{t("common.addisTime")}</p>
        {hours && <WeeklyHoursEditor value={hours} onChange={setHours} />}
        <Button className="mt-3" onClick={() => saveHours.mutate()} loading={saveHours.isPending}>
          {t("common.save")}
        </Button>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-navy">{t("pro.daysOff")}</h2>
        <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
          <Field label={t("pro.from")}>
            <Input
              type="date"
              value={range.startDate}
              onChange={(e) => setRange({ ...range, startDate: e.target.value })}
            />
          </Field>
          <Field label={t("pro.to")}>
            <Input
              type="date"
              value={range.endDate}
              min={range.startDate}
              onChange={(e) => setRange({ ...range, endDate: e.target.value })}
            />
          </Field>
          <Button
            variant="secondary"
            disabled={!range.startDate}
            onClick={() => addOff.mutate()}
            loading={addOff.isPending}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t("pro.addDayOff")}
          </Button>
        </div>
        {off.data?.length === 0 && <EmptyState icon={CalendarX} title={t("pro.daysOff")} className="py-6" />}
        <ul className="mt-3 divide-y divide-line">
          {off.data?.map((o) => (
            <li key={o.id} className="flex items-center justify-between py-2">
              <span>
                {o.startDate} → {o.endDate}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("common.remove")}
                onClick={() => delOff.mutate(o.id)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
