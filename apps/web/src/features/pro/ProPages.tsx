// Professional portal pages: apply, dashboard, calendar (Prompt 6).
import {
  type AuthResponse,
  type BookingDto,
  TIMEZONE_ADDIS,
  fmtMoney,
  professionalSignupSchema,
  zonedParts,
} from "@healconnect/shared";
import {
  Alert,
  Button,
  Checkbox,
  ConfirmDialog,
  ErrorState,
  Field,
  Input,
  PhoneInput,
  Rating,
  Skeleton,
  Switch,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarX,
  CheckCircle2,
  ClipboardList,
  Plus,
  SlidersHorizontal,
  Star,
  Trash2,
  Wallet,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useFormat } from "../../lib/format";
import { useUnsavedChanges } from "../../lib/useUnsavedChanges";
import { LoadError } from "../../components/Query";
import { useAuth } from "../auth/auth-context";
import { AuthShell } from "../auth/AuthShell";
import { useProMe } from "./api";
import { OrgDashboardCard } from "./ProOrganizationPage";
import { ProHeaderBar, ProPanel } from "./ProLayout";
import { ProBookingWhen, ProRowActions } from "./ProBookingsEarnings";
import { useProBookingActions } from "./useProBookingActions";
import { WeeklyHoursEditor, hoursProblems } from "./OnboardingPage";

// ---------- Apply ----------
export function ProApplyPage() {
  const { t } = useTranslation();
  const { setSession, user, logout } = useAuth();
  const navigate = useNavigate();
  useSeo(t("pro.applyTitle"));
  const [f, setF] = React.useState({ fullName: "", email: "", phone: "+251", password: "", consent: false });
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);
  // "For professionals" goes straight to the portal for professionals (PRO-24)
  if (user?.role === "PROFESSIONAL") return <Navigate to="/pro" replace />;
  if (user)
    return (
      <AuthShell title={t("pro.applyTitle")} subtitle={t("pro.applyBody")}>
        <Alert tone="info">{t("pro.applySignedIn")}</Alert>
        <Button block size="lg" variant="secondary" className="mt-4" onClick={() => void logout()}>
          {t("nav.logout")}
        </Button>
      </AuthShell>
    );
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
  organization?: { name: string } | null;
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
  const f = useFormat(TIMEZONE_ADDIS);
  useSeo(t("pro.dashboard"));
  const q = useQuery({
    queryKey: ["pro-dashboard"],
    queryFn: () => api.get<Dashboard>("/pro/dashboard"),
    refetchInterval: 60_000,
  });
  if (q.isLoading)
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 rounded-none" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 rounded-none" />
          ))}
        </div>
        <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
          <Skeleton className="h-64 rounded-none" />
          <Skeleton className="h-64 rounded-none" />
        </div>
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
      <ProHeaderBar
        title={t("pro.dashboard")}
        description={t("common.addisTime")}
        actions={
          <>
            <Button asChild size="sm" variant="secondary" className="rounded-full">
              <Link to="/pro/availability">
                <CalendarDays className="h-4 w-4" aria-hidden />
                {t("pro.calendar")}
              </Link>
            </Button>
            <Button asChild size="sm" className="rounded-full">
              <Link to="/pro/bookings">
                <ClipboardList className="h-4 w-4" aria-hidden />
                {t("pro.bookings")}
              </Link>
            </Button>
          </>
        }
      />
      <OrgDashboardCard />

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col justify-between border border-line border-t-2 border-t-teal bg-surface p-5 shadow-soft">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                {t("pro.earningsMonth")}
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-navy">
                {fmtMoney(d.earningsThisMonth.ETB, "ETB")}
              </p>
              {d.earningsThisMonth.USD > 0 && (
                <p className="mt-0.5 text-sm text-ink-muted">+ {fmtMoney(d.earningsThisMonth.USD, "USD")}</p>
              )}
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-teal-soft text-teal-dark">
              <Wallet className="h-5 w-5" aria-hidden />
            </span>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-xs">
            <span className="text-ink-muted">
              {t("pro.balance")}: <strong className="text-navy">{fmtMoney(d.balance.ETB, "ETB")}</strong>
            </span>
            <Link to="/pro/earnings" className="font-semibold text-teal hover:underline">
              {t("common.seeAll")}
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between border border-line border-t-2 border-t-rating bg-surface p-5 shadow-soft">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                {t("profile.reviews")}
              </p>
              <p className="mt-2 flex items-baseline gap-2 text-2xl font-bold tabular-nums text-navy">
                <span>{d.rating.average ? d.rating.average.toFixed(1) : "–"}</span>
                <span className="text-sm font-normal text-ink-muted">
                  ({t("common.reviews", { count: d.rating.count })})
                </span>
              </p>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-warning/10 text-rating">
              <Star className="h-5 w-5 fill-rating text-rating" aria-hidden />
            </span>
          </div>
          <div className="mt-4 border-t border-line pt-3">
            {d.rating.average ? (
              <Rating
                value={d.rating.average}
                label={t("common.ratingLabel", { value: d.rating.average.toFixed(1) })}
              />
            ) : (
              <p className="text-xs text-ink-muted">{t("profile.noReviews")}</p>
            )}
          </div>
        </div>

        <div className="flex flex-col justify-between border border-line border-t-2 border-t-navy bg-surface p-5 shadow-soft">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                {t("pro.completeness")}
              </p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-navy">{d.completeness.percent}%</p>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-page text-navy">
              <CheckCircle2 className="h-5 w-5" aria-hidden />
            </span>
          </div>
          <div className="mt-4 space-y-2 border-t border-line pt-3">
            <div className="h-2 w-full overflow-hidden rounded-full bg-page">
              <div
                className="h-full rounded-full bg-teal transition-all"
                style={{ width: `${d.completeness.percent}%` }}
              />
            </div>
            {d.completeness.percent < 100 && (
              <Link
                to="/pro/onboarding"
                className="inline-block text-xs font-semibold text-teal hover:underline"
              >
                {t("pro.updateSettings")}
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Balanced 2-Column Workspace */}
      <div className="grid items-start gap-6 xl:grid-cols-[1.45fr_1fr]">
        <div className="space-y-6">
          <ProPanel
            title={t("pro.todaySessions")}
            icon={CalendarCheck}
            action={
              d.today.length > 0 && (
                <span className="rounded-full bg-teal-soft px-2.5 py-0.5 text-xs font-semibold text-teal-dark">
                  {d.today.length}
                </span>
              )
            }
            bodyClassName={d.today.length === 0 ? "p-6" : "px-5 py-2"}
          >
            {d.today.length === 0 ? (
              <div className="flex items-center gap-3 text-sm text-ink-muted">
                <CalendarClock className="h-5 w-5 shrink-0 text-ink-muted/70" aria-hidden />
                <p>{t("pro.noSessionsToday")}</p>
              </div>
            ) : (
              <BookingRows rows={d.today} />
            )}
          </ProPanel>

          <ProPanel
            title={t("pro.upcoming")}
            icon={CalendarDays}
            action={
              <Link
                to="/pro/bookings"
                className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-teal transition-colors hover:border-teal"
              >
                {t("common.seeAll")}
              </Link>
            }
            bodyClassName={d.upcoming.length === 0 ? "p-6" : "px-5 py-2"}
          >
            {d.upcoming.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-sm text-ink-muted">
                  <CalendarX className="h-5 w-5 shrink-0 text-ink-muted/70" aria-hidden />
                  <p>{t("bookings.emptyUpcoming")}</p>
                </div>
                <Link to="/pro/availability" className="text-xs font-semibold text-teal hover:underline">
                  {t("pro.calendar")}
                </Link>
              </div>
            ) : (
              <BookingRows rows={d.upcoming} />
            )}
          </ProPanel>
        </div>

        <ProPanel title={t("pro.latestReviews")} icon={Star} bodyClassName="p-5">
          {d.latestReviews.length === 0 ? (
            <div className="flex items-center gap-3 py-2 text-sm text-ink-muted">
              <Star className="h-5 w-5 shrink-0 text-ink-muted/70" aria-hidden />
              <p>{t("profile.noReviews")}</p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {d.latestReviews.map((r) => (
                <li key={r.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <Rating value={r.rating} label={t("common.ratingLabel", { value: r.rating })} />
                    <span className="text-xs text-ink-muted">{f.date(r.createdAt)}</span>
                  </div>
                  {r.text && <p className="mt-2 text-sm leading-relaxed text-ink">{r.text}</p>}
                </li>
              ))}
            </ul>
          )}
        </ProPanel>
      </div>
    </div>
  );
}

export function BookingRows({ rows }: { rows: DashBooking[] }) {
  const { t } = useTranslation();
  const actions = useProBookingActions();
  return (
    <>
      <ul className="divide-y divide-line">
        {rows.map((b) => (
          <li key={b.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <ProBookingWhen
                startsAt={b.startsAt}
                clientName={b.clientName}
                sessionType={b.sessionType}
                durationMinutes={b.durationMinutes}
              />
              <Link
                to={`/pro/bookings/${b.id}`}
                className="inline-flex min-h-touch items-center text-sm font-semibold text-teal hover:underline"
              >
                {t("pro.openBooking")}
                <span className="sr-only"> · {b.clientName}</span>
              </Link>
            </div>
            <ProRowActions b={b} actions={actions} />
          </li>
        ))}
      </ul>
      {actions.dialog}
    </>
  );
}

// ---------- Availability ----------
/** "YYYY-MM-DD" for a moment, in Addis Ababa */
const addisDate = (d: Date | string) => {
  const p = zonedParts(d, TIMEZONE_ADDIS);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
};

/**
 * Working hours, days off and booking mode in one place (PRO-15, PRO-10). Problems in the hours are marked on
 * the day; past days off are refused; sessions inside new days off are listed first.
 */
export function ProCalendarPage() {
  const { t } = useTranslation();
  useSeo(t("pro.calendar"));
  const qc = useQueryClient();
  const toast = useToast();
  const f = useFormat(TIMEZONE_ADDIS);
  const me = useProMe();
  const [hours, setHours] = React.useState<{ weekday: number; startTime: string; endTime: string }[] | null>(
    null,
  );
  React.useEffect(() => {
    if (me.data && !hours) setHours(me.data.weeklyHours);
  }, [me.data, hours]);
  const hoursDirty = !!hours && !!me.data && JSON.stringify(hours) !== JSON.stringify(me.data.weeklyHours);
  const guard = useUnsavedChanges(hoursDirty);
  const [confirmEmpty, setConfirmEmpty] = React.useState(false);
  const off = useQuery({
    queryKey: ["time-off"],
    queryFn: () =>
      api.get<{ id: string; startDate: string; endDate: string; reason: string | null }[]>("/pro/time-off"),
  });
  const upcoming = useQuery({
    queryKey: ["pro-bookings", "upcoming"],
    queryFn: () => api.get<BookingDto[]>("/pro/bookings", { scope: "upcoming" }),
  });
  const today = addisDate(new Date());
  const [range, setRange] = React.useState({ startDate: "", endDate: "" });
  const end = range.endDate || range.startDate;
  const rangeError = range.startDate && range.startDate < today ? t("pro.dayOffPast") : undefined;
  const inRange = (upcoming.data ?? []).filter((b) => {
    const day = addisDate(b.startsAt);
    return !!range.startDate && day >= range.startDate && day <= end;
  });
  const problems = hours ? hoursProblems(hours, t) : {};
  const saveHours = useMutation({
    mutationFn: () => api.put("/pro/availability", { weeklyHours: hours }),
    onSuccess: () => {
      setConfirmEmpty(false);
      void qc.invalidateQueries({ queryKey: ["pro-me"] });
      toast({ title: t("common.saved"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const addOff = useMutation({
    mutationFn: () => api.post("/pro/time-off", { ...range, endDate: end }),
    onSuccess: () => {
      setRange({ startDate: "", endDate: "" });
      toast({ title: t("pro.dayOffAdded"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["time-off"] });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const delOff = useMutation({
    mutationFn: (id: string) => api.delete(`/pro/time-off/${id}`),
    onSuccess: () => {
      toast({ title: t("pro.dayOffRemoved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["time-off"] });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const mode = useMutation({
    mutationFn: (instantBooking: boolean) => api.put("/pro/settings/booking-mode", { instantBooking }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["pro-me"] }),
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const live = me.data?.status === "APPROVED";
  const onSaveHours = () => {
    if (Object.keys(problems).length) return;
    if (live && hours?.length === 0) return setConfirmEmpty(true);
    saveHours.mutate();
  };
  const fmtDay = (d: string) => f.date(`${d}T12:00:00+03:00`);

  if (me.isError && !me.data) return <LoadError headingLevel={1} onRetry={me.refetch} />;
  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("pro.calendar")} description={t("common.addisTime")} />

      <div className="grid items-start gap-6 xl:grid-cols-[1.35fr_1fr]">
        <ProPanel title={t("pro.weeklyHours")} icon={CalendarClock}>
          {hours ? <WeeklyHoursEditor value={hours} onChange={setHours} /> : <Skeleton className="h-60" />}
          <div className="mt-5 flex items-center justify-end border-t border-line pt-4">
            <Button
              className="rounded-full px-6"
              onClick={onSaveHours}
              loading={saveHours.isPending}
              disabled={!hoursDirty || Object.keys(problems).length > 0}
            >
              {t("common.save")}
            </Button>
          </div>
        </ProPanel>

        <div className="space-y-6">
          <ProPanel title={t("pro.bookingMode")} icon={SlidersHorizontal}>
            <Switch
              checked={me.data?.instantBooking ?? true}
              disabled={!me.data || mode.isPending}
              onCheckedChange={(v) => mode.mutate(v)}
              label={t("pro.instant")}
              description={me.data?.instantBooking ? t("pro.instantHint") : t("pro.manualHint")}
            />
          </ProPanel>

          <ProPanel title={t("pro.daysOff")} icon={CalendarX}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <Field label={t("pro.from")} error={rangeError}>
                <Input
                  type="date"
                  min={today}
                  value={range.startDate}
                  onChange={(e) => setRange({ ...range, startDate: e.target.value })}
                />
              </Field>
              <Field label={t("pro.to")}>
                <Input
                  type="date"
                  value={range.endDate}
                  min={range.startDate || today}
                  onChange={(e) => setRange({ ...range, endDate: e.target.value })}
                />
              </Field>
              <Button
                variant="secondary"
                className="rounded-full sm:mt-7"
                disabled={
                  !range.startDate || !!rangeError || (!!range.endDate && range.endDate < range.startDate)
                }
                onClick={() => addOff.mutate()}
                loading={addOff.isPending}
              >
                <Plus className="h-4 w-4" aria-hidden />
                {t("pro.addDayOff")}
              </Button>
            </div>
            {inRange.length > 0 && (
              <Alert tone="warning" title={t("pro.dayOffBookingsTitle")} className="mt-4">
                <p>{t("pro.dayOffBookingsBody")}</p>
                <ul className="mt-2 space-y-1">
                  {inRange.map((b) => (
                    <li key={b.id}>
                      <Link to={`/pro/bookings/${b.id}`} className="font-semibold underline">
                        {f.day(b.startsAt)} {f.time(b.startsAt)} · {b.client.displayName}
                      </Link>
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
            {off.isError && !off.data ? (
              <LoadError headingLevel={3} onRetry={off.refetch} />
            ) : off.data?.length === 0 ? (
              <p className="mt-4 flex items-center gap-2 border-t border-line pt-4 text-sm text-ink-muted">
                <CalendarX className="h-4 w-4 shrink-0" aria-hidden />
                {t("pro.dayOffsEmpty")}
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-line border-t border-line pt-2">
                {off.data?.map((o) => {
                  const label =
                    o.startDate === o.endDate
                      ? fmtDay(o.startDate)
                      : `${fmtDay(o.startDate)} – ${fmtDay(o.endDate)}`;
                  return (
                    <li key={o.id} className="flex items-center justify-between py-2.5 text-sm">
                      <span className="font-medium text-navy">{label}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`${t("common.remove")}: ${label}`}
                        loading={delOff.isPending && delOff.variables === o.id}
                        onClick={() => delOff.mutate(o.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </ProPanel>
        </div>
      </div>
      {guard}
      <ConfirmDialog
        open={confirmEmpty}
        onOpenChange={setConfirmEmpty}
        title={t("pro.noHoursTitle")}
        description={t("pro.noHoursBody")}
        confirmLabel={t("pro.saveAnyway")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        loading={saveHours.isPending}
        onConfirm={() => saveHours.mutate()}
      />
    </div>
  );
}
