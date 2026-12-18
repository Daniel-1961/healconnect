// Stage O4 in the /org area: members' shifts and closed days, prices, and the go-live checklist.
import {
  ApiError,
  ORG_DURATIONS,
  ORG_SESSION_TYPES,
  type OrgCalendarDto,
  type OrgFeeDto,
  type OrgLiveMissing,
  type OrgSessionType,
  type OrgShiftDto,
  TIMEZONE_ADDIS,
  zonedParts,
} from "@healconnect/shared";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Input,
  Skeleton,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CalendarX,
  Check,
  CircleDashed,
  ExternalLink,
  Globe,
  Plus,
  Tags,
  Trash2,
  Users,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api, assetUrl } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useUnsavedChanges } from "../../lib/useUnsavedChanges";
import { hoursProblems, WeeklyHoursEditor } from "../pro/OnboardingPage";
import { ProHeaderBar, ProPanel } from "../pro/ProLayout";
import { orgKeys, useOrgCalendar, useOrgFees, useOrgLive, useShiftSummary } from "./api";
import { useOrgContext } from "./OrgLayout";

/** "YYYY-MM-DD" today in Addis Ababa */
function addisToday() {
  const p = zonedParts(new Date(), TIMEZONE_ADDIS);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

// ---------- Calendar ----------

export function OrgCalendarPage() {
  const { t } = useTranslation();
  useSeo(t("orgCal.title"));
  const q = useOrgCalendar();
  const [editing, setEditing] = React.useState<OrgCalendarDto["members"][number] | null>(null);
  const summary = useShiftSummary();

  if (q.isError && !q.data) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgCal.title")} description={t("orgCal.body")} />
      <div className="grid items-start gap-6 xl:grid-cols-[1.35fr_1fr]">
        <ProPanel title={t("orgCal.shifts")} icon={CalendarClock} bodyClassName="p-0">
          {!q.data ? (
            <Skeleton className="m-5 h-40" />
          ) : q.data.members.length === 0 ? (
            <EmptyState
              icon={Users}
              title={t("orgArea.noMembers")}
              description={t("orgCal.noMembersBody")}
              action={
                <Button asChild variant="secondary" className="rounded-full">
                  <Link to="/org/members">{t("orgArea.manageMembers")}</Link>
                </Button>
              }
              className="py-10"
            />
          ) : (
            <ul className="divide-y divide-line">
              {q.data.members.map((m) => (
                <li
                  key={m.professionalId}
                  className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <Avatar name={m.fullName} src={assetUrl(m.photoUrl)} size={40} className="shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-navy">
                        {[m.title, m.fullName].filter(Boolean).join(" ")}
                      </p>
                      {m.shifts.length ? (
                        <p className="mt-0.5 text-sm text-ink-muted">{summary(m.shifts)}</p>
                      ) : (
                        <Badge tone="warning" className="mt-1">
                          {t("orgCal.noShifts")}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="shrink-0 rounded-full"
                    onClick={() => setEditing(m)}
                  >
                    {t("orgCal.editShifts")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </ProPanel>
        <Closures closures={q.data?.closures} />
      </div>
      <Dialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing ? t("orgCal.shiftsOf", { name: editing.fullName }) : ""}
        description={t("orgCal.shiftsHint")}
        closeLabel={t("common.close")}
        className="max-w-2xl"
      >
        {editing && <ShiftEditor member={editing} onDone={() => setEditing(null)} />}
      </Dialog>
    </div>
  );
}

function ShiftEditor({ member, onDone }: { member: OrgCalendarDto["members"][number]; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [hours, setHours] = React.useState<OrgShiftDto[]>(member.shifts);
  const problems = hoursProblems(hours, t);
  const save = useMutation({
    mutationFn: () =>
      api.put<OrgCalendarDto>(`/org/calendar/members/${member.professionalId}/shifts`, { shifts: hours }),
    onSuccess: (next) => {
      qc.setQueryData(orgKeys.calendar, next);
      void qc.invalidateQueries({ queryKey: orgKeys.live });
      toast({ title: t("common.saved"), tone: "success" });
      onDone();
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  return (
    <div>
      <WeeklyHoursEditor value={hours} onChange={setHours} />
      <div className="mt-5 flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="secondary" className="rounded-full" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button
          className="rounded-full px-6"
          loading={save.isPending}
          disabled={Object.keys(problems).length > 0}
          onClick={() => save.mutate()}
        >
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

function Closures({ closures }: { closures?: OrgCalendarDto["closures"] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const f = useFormat(TIMEZONE_ADDIS);
  const today = addisToday();
  const [range, setRange] = React.useState({ startDate: "", endDate: "", reason: "" });
  const end = range.endDate || range.startDate;
  const rangeError = range.startDate && range.startDate < today ? t("pro.dayOffPast") : undefined;
  const onDone = (next: OrgCalendarDto, title: string) => {
    qc.setQueryData(orgKeys.calendar, next);
    toast({ title, tone: "success" });
  };
  const add = useMutation({
    mutationFn: () =>
      api.post<OrgCalendarDto>("/org/calendar/closures", {
        startDate: range.startDate,
        endDate: end,
        reason: range.reason.trim() || undefined,
      }),
    onSuccess: (next) => {
      setRange({ startDate: "", endDate: "", reason: "" });
      onDone(next, t("orgCal.closedAdded"));
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete<OrgCalendarDto>(`/org/calendar/closures/${id}`),
    onSuccess: (next) => onDone(next, t("orgCal.closedRemoved")),
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const fmtDay = (d: string) => f.date(`${d}T12:00:00+03:00`);
  return (
    <ProPanel title={t("orgCal.closed")} icon={CalendarX}>
      <p className="mb-4 text-sm text-ink-muted">{t("orgCal.closedBody")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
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
            min={range.startDate || today}
            value={range.endDate}
            onChange={(e) => setRange({ ...range, endDate: e.target.value })}
          />
        </Field>
        <Field label={t("orgCal.reason")} className="sm:col-span-2">
          <Input
            maxLength={200}
            value={range.reason}
            placeholder={t("orgCal.reasonPlaceholder")}
            onChange={(e) => setRange({ ...range, reason: e.target.value })}
          />
        </Field>
      </div>
      <Button
        variant="secondary"
        className="mt-3 rounded-full"
        disabled={!range.startDate || !!rangeError || (!!range.endDate && range.endDate < range.startDate)}
        loading={add.isPending}
        onClick={() => add.mutate()}
      >
        <Plus className="h-4 w-4" aria-hidden />
        {t("orgCal.addClosed")}
      </Button>
      {!closures ? null : closures.length === 0 ? (
        <p className="mt-4 flex items-center gap-2 border-t border-line pt-4 text-sm text-ink-muted">
          <CalendarX className="h-4 w-4 shrink-0" aria-hidden />
          {t("orgCal.noClosed")}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-line border-t border-line pt-2">
          {closures.map((c) => {
            const label =
              c.startDate === c.endDate
                ? fmtDay(c.startDate)
                : `${fmtDay(c.startDate)} – ${fmtDay(c.endDate)}`;
            return (
              <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="font-medium text-navy">{label}</span>
                  {c.reason && <span className="block truncate text-ink-muted">{c.reason}</span>}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${t("common.remove")}: ${label}`}
                  loading={del.isPending && del.variables === c.id}
                  onClick={() => del.mutate(c.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </ProPanel>
  );
}

// ---------- Prices ----------

type PriceGrid = Record<string, string>;
const cellKey = (type: OrgSessionType, minutes: number) => `${type}:${minutes}`;
const toGrid = (fees: OrgFeeDto[]): PriceGrid =>
  Object.fromEntries(fees.map((f) => [cellKey(f.sessionType, f.durationMinutes), String(f.priceEtb)]));

/** Online prices in birr: one cell per kind of session and length; an empty cell is not offered. */
export function OrgPricesPage() {
  const { t } = useTranslation();
  useSeo(t("orgFees.title"));
  const qc = useQueryClient();
  const toast = useToast();
  const q = useOrgFees();
  const [grid, setGrid] = React.useState<PriceGrid | null>(null);
  React.useEffect(() => {
    if (q.data && !grid) setGrid(toGrid(q.data));
  }, [q.data, grid]);
  const saved = q.data ? toGrid(q.data) : null;
  const clean = (g: PriceGrid) => Object.fromEntries(Object.entries(g).filter(([, v]) => v.trim() !== ""));
  const dirty = !!grid && !!saved && JSON.stringify(clean(grid)) !== JSON.stringify(clean(saved));
  const guard = useUnsavedChanges(dirty);
  const invalid = Object.entries(grid ?? {}).filter(([, v]) => {
    if (v.trim() === "") return false;
    const n = Number(v);
    return !Number.isInteger(n) || n < 1 || n > 1_000_000;
  });
  const save = useMutation({
    mutationFn: () => {
      const fees = Object.entries(clean(grid!)).map(([k, v]) => {
        const [sessionType, minutes] = k.split(":");
        return { sessionType, durationMinutes: Number(minutes), priceEtb: Number(v) };
      });
      return api.put<OrgFeeDto[]>("/org/fees", { fees });
    },
    onSuccess: (next) => {
      qc.setQueryData(orgKeys.fees, next);
      setGrid(toGrid(next));
      void qc.invalidateQueries({ queryKey: orgKeys.live });
      toast({ title: t("common.saved"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });

  if (q.isError && !q.data) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgFees.title")} description={t("orgFees.body")} />
      <ProPanel title={t("orgFees.online")} icon={Tags}>
        {!grid ? (
          <Skeleton className="h-48" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-sm">
                <caption className="sr-only">{t("orgFees.tableCaption")}</caption>
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-ink-muted">
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      {t("orgFees.kind")}
                    </th>
                    {ORG_DURATIONS.map((m) => (
                      <th key={m} scope="col" className="px-2 py-2 font-semibold">
                        {t("orgFees.minutes", { count: m })}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {ORG_SESSION_TYPES.map((type) => (
                    <tr key={type}>
                      <th scope="row" className="py-2 pr-3 text-left font-medium text-navy">
                        {t(`sessionTypes.${type}`)}
                      </th>
                      {ORG_DURATIONS.map((m) => {
                        const k = cellKey(type, m);
                        const bad = invalid.some(([ik]) => ik === k);
                        return (
                          <td key={m} className="px-2 py-2">
                            <Input
                              inputMode="numeric"
                              aria-label={`${t(`sessionTypes.${type}`)}, ${t("orgFees.minutes", { count: m })}`}
                              aria-invalid={bad || undefined}
                              placeholder="—"
                              value={grid[k] ?? ""}
                              onChange={(e) =>
                                setGrid({ ...grid, [k]: e.target.value.replace(/[^\d]/g, "") })
                              }
                              className="text-right"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-ink-muted">{t("orgFees.hint")}</p>
            {invalid.length > 0 && (
              <p className="mt-2 text-sm text-danger" role="alert">
                {t("orgFees.invalid")}
              </p>
            )}
            <div className="mt-5 flex justify-end border-t border-line pt-4">
              <Button
                className="rounded-full px-6"
                loading={save.isPending}
                disabled={!dirty || invalid.length > 0}
                onClick={() => save.mutate()}
              >
                {t("common.save")}
              </Button>
            </div>
          </>
        )}
      </ProPanel>
      {guard}
    </div>
  );
}

// ---------- Going live (overview panel) ----------

const CHECKS: { key: OrgLiveMissing; to?: string }[] = [
  { key: "approved" },
  { key: "subscription", to: "/org/subscription" },
  { key: "paused", to: "/org/subscription" },
  { key: "members", to: "/org/members" },
  { key: "shifts", to: "/org/calendar" },
  { key: "fees", to: "/org/prices" },
  { key: "ownerTwoStep" },
];

/** What is still needed before clients can find the organization, and the switch for the owner. */
export function GoLivePanel() {
  const { t } = useTranslation();
  const area = useOrgContext();
  const qc = useQueryClient();
  const toast = useToast();
  const f = useFormat();
  const q = useOrgLive();
  const [confirmOff, setConfirmOff] = React.useState(false);
  const isOwner = area.role === "OWNER";
  const set = useMutation({
    mutationFn: (live: boolean) => api.put("/org/live", { live }),
    onSuccess: (next, live) => {
      qc.setQueryData(orgKeys.live, next);
      setConfirmOff(false);
      toast({ title: live ? t("orgLive.wentLive") : t("orgLive.wentOffline"), tone: "success" });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "ORG_NOT_READY")
        void qc.invalidateQueries({ queryKey: orgKeys.live });
      toast({ title: apiErrorMessage(t, e), tone: "error" });
    },
  });
  if (q.isError && !q.data) return <LoadError headingLevel={2} onRetry={q.refetch} />;
  if (!q.data) return <Skeleton className="h-40" />;
  const live = q.data;
  const missing = new Set(live.missing);
  // "paused" only matters when it is actually the case
  const rows = CHECKS.filter((c) => c.key !== "paused" || missing.has("paused"));
  const publicPath = `/organizations/${area.organization.slug}`;

  return (
    <ProPanel title={t("orgLive.title")} icon={Globe}>
      {live.isLive ? (
        <Alert tone={missing.size ? "warning" : "success"} title={t("orgLive.isLive")}>
          {live.liveAt && <p>{t("orgLive.liveSince", { date: f.date(live.liveAt) })}</p>}
          {missing.size > 0 && <p className="mt-1">{t("orgLive.hiddenNow")}</p>}
          <Link to={publicPath} className="mt-2 inline-flex items-center gap-1 font-medium underline">
            {t("orgLive.openPublic")}
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </Alert>
      ) : (
        <p className="text-sm text-ink-muted">{t("orgLive.notLiveBody")}</p>
      )}
      <ul className="mt-4 space-y-2">
        {rows.map((c) => {
          const done = !missing.has(c.key);
          return (
            <li key={c.key} className="flex items-start gap-2.5 text-sm">
              {done ? (
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
              ) : (
                <CircleDashed className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              )}
              <span className={done ? "text-ink-muted" : "text-ink"}>
                <span className="sr-only">{done ? t("orgLive.done") : t("orgLive.todo")}: </span>
                {!done && c.to && (c.key !== "subscription" && c.key !== "paused" ? true : isOwner) ? (
                  <Link to={c.to} className="font-medium underline">
                    {t(`orgLive.check.${c.key}`)}
                  </Link>
                ) : (
                  t(`orgLive.check.${c.key}`)
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {isOwner ? (
        <div className="mt-5 border-t border-line pt-4">
          {live.isLive ? (
            <Button variant="secondary" className="rounded-full" onClick={() => setConfirmOff(true)}>
              {t("orgLive.goOffline")}
            </Button>
          ) : (
            <Button
              className="rounded-full"
              disabled={missing.size > 0}
              loading={set.isPending}
              onClick={() => set.mutate(true)}
            >
              {t("orgLive.goLive")}
            </Button>
          )}
        </div>
      ) : (
        <p className="mt-4 border-t border-line pt-4 text-xs text-ink-muted">{t("orgLive.ownerOnly")}</p>
      )}
      <ConfirmDialog
        open={confirmOff}
        onOpenChange={setConfirmOff}
        title={t("orgLive.offlineTitle")}
        description={t("orgLive.offlineBody")}
        confirmLabel={t("orgLive.goOffline")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        loading={set.isPending}
        onConfirm={() => set.mutate(false)}
      />
    </ProPanel>
  );
}
