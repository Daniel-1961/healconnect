// Care plans for professionals: the "next steps" card after a session, the plan form, the list of plans and
// one plan with its steps and assessment results. Dates are days in Addis Ababa time.
import {
  type BookingDto,
  type CarePlanDto,
  type CarePlanItemDto,
  type CarePlanItemType,
  type CarePlanTool,
  SESSION_TYPES,
  type SessionType,
  TIMEZONE_ADDIS,
} from "@healconnect/shared";
import {
  Alert,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  HeartHandshake,
  ListChecks,
  MessageSquareText,
  Plus,
  Trash2,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { LoadError, Query } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useUnsavedChanges } from "../../lib/useUnsavedChanges";
import {
  type PlanInput,
  type ProCareFilter,
  addisDayIn,
  fromAddisDay,
  toAddisDay,
  useCareDecisionsDue,
  useProCarePlan,
  useProCarePlanForBooking,
  useProCarePlans,
  useRefreshProCare,
} from "../careplans/api";
import { useProMe } from "./api";
import { ProHeaderBar, ProPanel } from "./ProLayout";

const EDITABLE = ["PROPOSED", "CHANGES_REQUESTED"];
const ENDABLE = ["PROPOSED", "CHANGES_REQUESTED", "ACTIVE"];
const TYPE_ICONS = { SESSION: CalendarCheck, ASSESSMENT: ClipboardCheck, ASSIGNMENT: BookOpen } as const;

/** Why a plan is in "Needs attention", or null. */
function attentionReason(p: CarePlanDto): string | null {
  if (["CHANGES_REQUESTED", "DECLINED", "EXPIRED"].includes(p.status)) return p.status;
  if (p.status !== "ACTIVE") return null;
  if (p.items.some((i) => i.flagged)) return "flagged";
  if (p.items.some((i) => i.status === "MISSED")) return "missed";
  return null;
}

// ---------------- Next steps card (completed booking) ----------------

/** Shown on a completed booking: create a care plan, say no follow-up is needed, or open the plan. */
export function CareNextSteps({ booking }: { booking: BookingDto }) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const toast = useToast();
  const refresh = useRefreshProCare();
  const plan = useProCarePlanForBooking(booking.id);
  const [asking, setAsking] = React.useState(false);
  const noFollowUp = useMutation({
    mutationFn: (note: string) =>
      api.post("/pro/care-plans", { bookingId: booking.id, noFollowUp: true, note: note || undefined }),
    onSuccess: () => {
      setAsking(false);
      toast({ title: t("care.noFollowUpDone"), tone: "success" });
      refresh();
    },
  });

  let body: React.ReactNode;
  if (plan.isLoading) body = <Skeleton className="h-16" />;
  else if (plan.isError) body = <LoadError onRetry={plan.refetch} />;
  else if (plan.data?.status === "NO_FOLLOW_UP")
    body = (
      <p className="text-sm text-ink-muted">
        {t("care.noFollowUpSaved", { date: f.date(plan.data.createdAt) })}
      </p>
    );
  else if (plan.data)
    body = (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge family="carePlan" status={plan.data.status} t={t} />
          {plan.data.progress.total > 0 && (
            <span className="text-ink-muted">{t("care.progress", plan.data.progress)}</span>
          )}
        </div>
        <Button asChild variant="secondary">
          <Link to={`/pro/care/${plan.data.id}`}>{t("care.viewPlan")}</Link>
        </Button>
      </div>
    );
  else
    body = (
      <div className="space-y-3">
        <p className="text-sm text-ink-muted">{t("care.nextStepsBody")}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button asChild>
            <Link to={`/pro/care/new?booking=${booking.id}`}>
              <Plus className="h-4 w-4" aria-hidden />
              {t("care.createPlan")}
            </Link>
          </Button>
          <Button variant="secondary" onClick={() => setAsking(true)}>
            {t("care.noFollowUp")}
          </Button>
        </div>
      </div>
    );

  return (
    <ProPanel title={t("care.nextSteps")} icon={HeartHandshake}>
      {body}
      <ConfirmDialog
        open={asking}
        onOpenChange={(o) => {
          if (!o) {
            setAsking(false);
            noFollowUp.reset();
          }
        }}
        title={t("care.noFollowUpTitle", { name: booking.client.displayName })}
        description={t("care.noFollowUpBody")}
        confirmLabel={t("care.noFollowUp")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        reason={{ label: t("care.noFollowUpNote"), hint: t("care.noFollowUpHint"), maxLength: 1000 }}
        loading={noFollowUp.isPending}
        error={noFollowUp.isError ? apiErrorMessage(t, noFollowUp.error) : null}
        onConfirm={(note) => noFollowUp.mutate(note)}
      />
    </ProPanel>
  );
}

// ---------------- List ----------------

const FILTERS: ProCareFilter[] = ["attention", "waiting", "active", "all"];

export function ProCareListPage() {
  const { t } = useTranslation();
  useSeo(t("care.title"));
  const [params, setParams] = useSearchParams();
  const tab = FILTERS.find((x) => x === params.get("tab")) ?? "attention";
  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("care.title")} description={t("care.subtitle")} />
      <DecisionsDue />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList className="flex-wrap rounded-sm border border-line bg-surface p-1 shadow-soft">
          {FILTERS.map((s) => (
            <TabsTrigger key={s} value={s} className="rounded-sm">
              {t(`care.tabs.${s}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {FILTERS.map((s) => (
          <TabsContent key={s} value={s} className="mt-4">
            <CarePlanList filter={s} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

function DecisionsDue() {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const q = useCareDecisionsDue();
  if (!q.data?.length) return null;
  return (
    <ProPanel title={t("care.decisionsTitle")} icon={ListChecks} bodyClassName="p-0">
      <p className="px-5 pt-4 text-sm text-ink-muted">{t("care.decisionsBody")}</p>
      <ul className="divide-y divide-line">
        {q.data.map((d) => (
          <li
            key={d.bookingId}
            className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="font-semibold text-navy">{d.clientDisplayName}</p>
              <p className="text-sm text-ink-muted">{t("care.sessionEnded", { date: f.date(d.endedAt) })}</p>
            </div>
            <Button asChild variant="secondary" size="sm">
              <Link to={`/pro/bookings/${d.bookingId}`}>{t("care.decide")}</Link>
            </Button>
          </li>
        ))}
      </ul>
    </ProPanel>
  );
}

function CarePlanList({ filter }: { filter: ProCareFilter }) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const q = useProCarePlans(filter);
  return (
    <Query
      q={q}
      isEmpty={(rows) => rows.length === 0}
      empty={{ icon: HeartHandshake, title: t(`care.empty.${filter}`), description: t("care.emptyBody") }}
    >
      {(rows) => (
        <div className="border border-line bg-surface shadow-soft">
          <ul className="divide-y divide-line">
            {rows.map((p) => {
              const reason = attentionReason(p);
              const next = p.items.find((i) => i.status === "PENDING");
              return (
                <li key={p.id}>
                  <Link
                    to={`/pro/care/${p.id}`}
                    className="flex flex-col gap-2 p-5 transition-colors hover:bg-page/40 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold text-navy">{p.client.displayName}</p>
                      <p className="text-sm text-ink-muted">
                        {t("care.progress", p.progress)}
                        {next && p.status === "ACTIVE" && (
                          <>
                            {" · "}
                            {t("care.nextStep", {
                              step: t(`care.types.${next.type}`),
                              date: f.date(next.dueAt),
                            })}
                          </>
                        )}
                        {p.status === "PROPOSED" && p.expiresAt && (
                          <> · {t("care.waitingUntil", { date: f.date(p.expiresAt) })}</>
                        )}
                      </p>
                      {reason && (
                        <p className="flex items-center gap-1.5 text-sm font-medium text-warning">
                          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                          {t(`care.reasons.${reason}`)}
                        </p>
                      )}
                    </div>
                    <StatusBadge
                      family="carePlan"
                      status={p.status}
                      t={t}
                      className="self-start sm:self-center"
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Query>
  );
}

// ---------------- One plan ----------------

function BackToCare() {
  const { t } = useTranslation();
  return (
    <Link
      to="/pro/care"
      className="mb-3 inline-flex min-h-touch items-center gap-1 text-sm font-semibold text-teal"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("care.backToCare")}
    </Link>
  );
}

export function ProCarePlanPage() {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const { id = "" } = useParams();
  const q = useProCarePlan(id);
  const toast = useToast();
  const refresh = useRefreshProCare();
  const [ending, setEnding] = React.useState(false);
  const end = useMutation({
    mutationFn: () => api.post(`/pro/care-plans/${id}/end`, {}),
    onSuccess: () => {
      setEnding(false);
      toast({ title: t("care.ended"), tone: "success" });
      refresh();
    },
  });
  const p = q.data;
  useSeo(p ? t("care.planFor", { name: p.client.displayName }) : t("care.title"));

  if (q.isLoading) return <Skeleton className="h-60" />;
  if (!p)
    return (
      <div>
        <BackToCare />
        <LoadError headingLevel={1} onRetry={q.refetch} />
      </div>
    );

  const name = p.client.displayName;
  const results = p.items.filter((i) => i.type === "ASSESSMENT" && i.score != null);
  const dates = [
    p.proposedAt && t("care.sentOn", { date: f.date(p.proposedAt) }),
    p.status === "PROPOSED" && p.expiresAt && t("care.waitingUntil", { date: f.date(p.expiresAt) }),
    p.respondedAt && t("care.answeredOn", { date: f.date(p.respondedAt) }),
    p.endedAt && t("care.endedOn", { date: f.date(p.endedAt) }),
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <BackToCare />
        <ProHeaderBar
          title={t("care.planFor", { name })}
          description={dates.join(" · ")}
          actions={
            <>
              {EDITABLE.includes(p.status) && (
                <Button asChild variant="secondary">
                  <Link to={`/pro/care/${p.id}/edit`}>{t("care.editPlan")}</Link>
                </Button>
              )}
              {ENDABLE.includes(p.status) && (
                <Button variant="ghost" onClick={() => setEnding(true)}>
                  {t("care.endPlan")}
                </Button>
              )}
            </>
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 border border-line bg-surface p-5 shadow-soft">
        <StatusBadge family="carePlan" status={p.status} t={t} />
        {p.progress.total > 0 && (
          <span className="text-sm text-ink-muted">{t("care.progress", p.progress)}</span>
        )}
        <Link to={`/pro/bookings/${p.sourceBookingId}`} className="ml-auto text-sm font-semibold text-teal">
          {t("care.openSession")}
        </Link>
      </div>

      {p.clientComment && ["CHANGES_REQUESTED", "DECLINED"].includes(p.status) && (
        <Alert
          tone="warning"
          title={t(p.status === "DECLINED" ? "care.clientDeclined" : "care.clientAsked", { name })}
        >
          <p className="whitespace-pre-wrap">{p.clientComment}</p>
        </Alert>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[1.3fr_1fr]">
        <ProPanel title={t("care.steps")} icon={ListChecks} bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {p.items.map((i) => (
              <CareItemRow key={i.id} item={i} />
            ))}
          </ul>
        </ProPanel>

        <div className="space-y-6">
          <ProPanel title={t("care.message")} icon={MessageSquareText}>
            <p className="whitespace-pre-wrap text-sm text-ink">{p.message}</p>
            {p.goals.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-semibold text-navy">{t("care.goals")}</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ink">
                  {p.goals.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </>
            )}
          </ProPanel>

          <ProPanel title={t("care.results")} icon={ClipboardCheck}>
            {results.length === 0 ? (
              <p className="text-sm text-ink-muted">{t("care.resultsEmpty")}</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {results.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-ink">
                      {t(`care.tools.${i.tool}`)} · {f.date(i.completedAt ?? i.dueAt)}
                    </span>
                    <span className={i.flagged ? "font-semibold text-danger" : "font-semibold text-navy"}>
                      {t("care.score", { score: i.score })} · {t(`selfHelp.band.${i.band}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ProPanel>
        </div>
      </div>

      <ConfirmDialog
        open={ending}
        onOpenChange={(o) => {
          if (!o) {
            setEnding(false);
            end.reset();
          }
        }}
        title={t("care.endTitle", { name })}
        description={t("care.endBody")}
        confirmLabel={t("care.endPlan")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={end.isPending}
        error={end.isError ? apiErrorMessage(t, end.error) : null}
        onConfirm={() => end.mutate()}
      />
    </div>
  );
}

function CareItemRow({ item: i }: { item: CarePlanItemDto }) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const Icon = TYPE_ICONS[i.type];
  return (
    <li className="flex gap-3 px-5 py-4">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-teal" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-navy">
            {t(`care.types.${i.type}`)}
            {i.type === "SESSION" && i.sessionType && ` · ${t(`sessionTypes.${i.sessionType}`)}`}
            {i.type === "ASSESSMENT" && i.tool && ` · ${t(`care.tools.${i.tool}`)}`}
          </p>
          <StatusBadge family="careItem" status={i.status} t={t} />
        </div>
        {i.article && (
          <p className="text-sm">
            <Link to={`/self-help/${i.article.slug}`} className="font-medium text-teal">
              {i.article.title}
            </Link>
          </p>
        )}
        {i.task && <p className="whitespace-pre-wrap text-sm text-ink">{i.task}</p>}
        <p className="text-sm text-ink-muted">
          {i.status === "DONE" && i.completedAt
            ? t("care.doneOn", { date: f.date(i.completedAt) })
            : t("care.due", { date: f.date(i.dueAt) })}
          {i.score != null && ` · ${t("care.score", { score: i.score })}`}
          {i.bookingId && (
            <>
              {" · "}
              <Link to={`/pro/bookings/${i.bookingId}`} className="font-medium text-teal">
                {t("care.openSession")}
              </Link>
            </>
          )}
        </p>
        {i.flagged && (
          <p className="flex items-center gap-1.5 text-sm font-semibold text-danger">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            {t("care.flagged")}
          </p>
        )}
      </div>
    </li>
  );
}

// ---------------- Create / change ----------------

interface Row {
  key: string;
  type: CarePlanItemType;
  day: string;
  sessionType: SessionType;
  tool: CarePlanTool;
  articleId: string;
  task: string;
}
interface FormState {
  message: string;
  goals: string[];
  rows: Row[];
}
interface ArticleOption {
  id: string;
  title: string;
}

let rowSeq = 0;
const newRow = (type: CarePlanItemType, sessionType: SessionType, days = 14): Row => ({
  key: `r${++rowSeq}`,
  type,
  day: addisDayIn(days),
  sessionType,
  tool: "PHQ9",
  articleId: "",
  task: "",
});

/** /pro/care/new?booking=… and /pro/care/:id/edit */
export function ProCarePlanEditPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const bookingId = params.get("booking") ?? "";
  const editing = !!id;

  const plan = useProCarePlan(id);
  const booking = useQuery({
    queryKey: ["pro-bookings", "one", bookingId],
    queryFn: () => api.get<BookingDto>(`/pro/bookings/${bookingId}`),
    enabled: !editing && !!bookingId,
  });
  const existing = useProCarePlanForBooking(bookingId, !editing);
  useSeo(t("care.title"));

  if (editing) {
    if (plan.isLoading) return <Skeleton className="h-60" />;
    if (!plan.data) return <LoadError headingLevel={1} onRetry={plan.refetch} />;
    if (!EDITABLE.includes(plan.data.status)) return <Navigate to={`/pro/care/${id}`} replace />;
    return <PlanForm plan={plan.data} name={plan.data.client.displayName} />;
  }
  if (!bookingId) return <Navigate to="/pro/care" replace />;
  if (booking.isLoading || existing.isLoading) return <Skeleton className="h-60" />;
  if (!booking.data) return <LoadError headingLevel={1} onRetry={booking.refetch} />;
  if (existing.data) return <Navigate to={`/pro/care/${existing.data.id}`} replace />;
  return <PlanForm booking={booking.data} name={booking.data.client.displayName} />;
}

function initialState(plan: CarePlanDto | undefined, sessionType: SessionType): FormState {
  if (!plan) return { message: "", goals: [""], rows: [newRow("SESSION", sessionType)] };
  return {
    message: plan.message ?? "",
    goals: plan.goals.length ? plan.goals : [""],
    rows: plan.items
      .filter((i) => i.status !== "CANCELLED")
      .map((i) => ({
        key: `r${++rowSeq}`,
        type: i.type,
        day: toAddisDay(i.dueAt),
        sessionType: i.sessionType ?? sessionType,
        tool: i.tool ?? "PHQ9",
        articleId: i.article?.id ?? "",
        task: i.task ?? "",
      })),
  };
}

type Errors = { message?: string; steps?: string; rows: Record<string, { day?: string; task?: string }> };

function validate(s: FormState, t: (k: string) => string): Errors | null {
  const e: Errors = { rows: {} };
  const min = addisDayIn(1);
  const max = addisDayIn(365);
  if (!s.message.trim()) e.message = t("care.errMessage");
  if (s.rows.length === 0) e.steps = t("care.errSteps");
  for (const r of s.rows) {
    const re: { day?: string; task?: string } = {};
    if (!r.day || r.day < min || r.day > max) re.day = t("care.errDate");
    if (r.type === "ASSIGNMENT" && !r.task.trim() && !r.articleId) re.task = t("care.errAssignment");
    if (re.day || re.task) e.rows[r.key] = re;
  }
  return e.message || e.steps || Object.keys(e.rows).length ? e : null;
}

function toInput(s: FormState): PlanInput {
  return {
    message: s.message.trim(),
    goals: s.goals.map((g) => g.trim()).filter(Boolean),
    items: s.rows.map((r) => ({
      type: r.type,
      dueAt: fromAddisDay(r.day),
      sessionType: r.type === "SESSION" ? r.sessionType : undefined,
      tool: r.type === "ASSESSMENT" ? r.tool : undefined,
      articleId: r.type === "ASSIGNMENT" && r.articleId ? r.articleId : undefined,
      task: r.type === "ASSIGNMENT" && r.task.trim() ? r.task.trim() : undefined,
    })),
  };
}

function PlanForm({ plan, booking, name }: { plan?: CarePlanDto; booking?: BookingDto; name: string }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const refresh = useRefreshProCare();
  const me = useProMe();
  const offered: readonly SessionType[] = me.data?.sessionTypes.length ? me.data.sessionTypes : SESSION_TYPES;
  const defaultType = (booking?.sessionType as SessionType | undefined) ?? offered[0] ?? "VIDEO";
  const [initial] = React.useState(() => initialState(plan, defaultType));
  const [s, setS] = React.useState(initial);
  const [errors, setErrors] = React.useState<Errors | null>(null);
  const [savedId, setSavedId] = React.useState<string | null>(null);
  const articles = useQuery({
    queryKey: ["articles", i18n.language, "care-picker"],
    queryFn: () => api.get<ArticleOption[]>("/self-help/articles", { locale: i18n.language }),
    staleTime: 10 * 60_000,
  });

  const save = useMutation({
    mutationFn: (input: PlanInput) =>
      plan
        ? api.put<CarePlanDto>(`/pro/care-plans/${plan.id}`, input)
        : api.post<CarePlanDto>("/pro/care-plans", { ...input, bookingId: booking!.id }),
    onSuccess: (p) => {
      toast({ title: t("care.sent"), tone: "success" });
      refresh();
      setSavedId(p.id);
    },
  });

  const dirty = !savedId && JSON.stringify(s) !== JSON.stringify(initial);
  const leaveDialog = useUnsavedChanges(dirty);
  React.useEffect(() => {
    if (savedId) navigate(`/pro/care/${savedId}`, { replace: true });
  }, [savedId, navigate]);

  const setRow = (key: string, patch: Partial<Row>) =>
    setS((x) => ({ ...x, rows: x.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const found = validate(s, t);
    setErrors(found);
    if (!found) save.mutate(toInput(s));
  };

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <div>
        <Link
          to={plan ? `/pro/care/${plan.id}` : `/pro/bookings/${booking!.id}`}
          className="mb-3 inline-flex min-h-touch items-center gap-1 text-sm font-semibold text-teal"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t("common.back")}
        </Link>
        <ProHeaderBar
          title={t(plan ? "care.editTitle" : "care.newTitle", { name })}
          description={t("care.formIntro")}
        />
      </div>

      {plan?.clientComment && plan.status === "CHANGES_REQUESTED" && (
        <Alert tone="warning" title={t("care.clientAsked", { name })}>
          <p className="whitespace-pre-wrap">{plan.clientComment}</p>
        </Alert>
      )}

      <ProPanel title={t("care.message")} icon={MessageSquareText}>
        <div className="space-y-4">
          <Field label={t("care.messageLabel")} hint={t("care.messageHint")} error={errors?.message}>
            <Textarea
              rows={4}
              maxLength={2000}
              value={s.message}
              onChange={(e) => setS({ ...s, message: e.target.value })}
            />
          </Field>
          <fieldset className="space-y-2">
            <legend className="hc-label">
              {t("care.goals")} <span className="font-normal text-ink-muted">({t("common.optional")})</span>
            </legend>
            <p className="text-sm text-ink-muted">{t("care.goalsHint")}</p>
            {s.goals.map((g, n) => (
              <Input
                key={n}
                maxLength={200}
                aria-label={t("care.goalN", { n: n + 1 })}
                placeholder={t("care.goalN", { n: n + 1 })}
                value={g}
                onChange={(e) => setS({ ...s, goals: s.goals.map((x, j) => (j === n ? e.target.value : x)) })}
              />
            ))}
            {s.goals.length < 3 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setS({ ...s, goals: [...s.goals, ""] })}
              >
                <Plus className="h-4 w-4" aria-hidden />
                {t("care.addGoal")}
              </Button>
            )}
          </fieldset>
        </div>
      </ProPanel>

      <ProPanel title={t("care.steps")} icon={ListChecks}>
        <p className="mb-4 text-sm text-ink-muted">{t("care.stepsHint")}</p>
        {errors?.steps && (
          <p role="alert" className="mb-3 text-sm font-medium text-danger">
            {errors.steps}
          </p>
        )}
        <ol className="space-y-4">
          {s.rows.map((r, n) => {
            const re = errors?.rows[r.key];
            return (
              <li key={r.key} className="border border-line bg-page/40 p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-navy">{t("care.stepN", { n: n + 1 })}</h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setS({ ...s, rows: s.rows.filter((x) => x.key !== r.key) })}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                    {t("care.removeStep")}
                  </Button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("care.stepType")} hint={t(`care.typeHints.${r.type}`)}>
                    <Select
                      value={r.type}
                      onChange={(e) => setRow(r.key, { type: e.target.value as CarePlanItemType })}
                    >
                      {(["SESSION", "ASSESSMENT", "ASSIGNMENT"] as const).map((x) => (
                        <option key={x} value={x}>
                          {t(`care.types.${x}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("care.dueDate")} error={re?.day}>
                    <Input
                      type="date"
                      min={addisDayIn(1)}
                      max={addisDayIn(365)}
                      value={r.day}
                      onChange={(e) => setRow(r.key, { day: e.target.value })}
                    />
                  </Field>
                  {r.type === "SESSION" && (
                    <Field label={t("care.sessionType")}>
                      <Select
                        value={r.sessionType}
                        onChange={(e) => setRow(r.key, { sessionType: e.target.value as SessionType })}
                      >
                        {offered.map((x) => (
                          <option key={x} value={x}>
                            {t(`sessionTypes.${x}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {r.type === "ASSESSMENT" && (
                    <Field label={t("care.tool")}>
                      <Select
                        value={r.tool}
                        onChange={(e) => setRow(r.key, { tool: e.target.value as CarePlanTool })}
                      >
                        {(["PHQ9", "GAD7"] as const).map((x) => (
                          <option key={x} value={x}>
                            {t(`care.tools.${x}`)}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {r.type === "ASSIGNMENT" && (
                    <>
                      <Field label={t("care.article")} optionalLabel={t("common.optional")}>
                        <Select
                          value={r.articleId}
                          onChange={(e) => setRow(r.key, { articleId: e.target.value })}
                        >
                          <option value="">{t("care.noArticle")}</option>
                          {/* Keep an article chosen earlier in the list even if it is in another language */}
                          {r.articleId && !articles.data?.some((a) => a.id === r.articleId) && (
                            <option value={r.articleId}>
                              {plan?.items.find((i) => i.article?.id === r.articleId)?.article?.title ??
                                t("care.chosenArticle")}
                            </option>
                          )}
                          {articles.data?.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.title}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field
                        label={t("care.task")}
                        hint={t("care.taskHint")}
                        error={re?.task}
                        className="sm:col-span-2"
                      >
                        <Textarea
                          rows={2}
                          maxLength={300}
                          value={r.task}
                          onChange={(e) => setRow(r.key, { task: e.target.value })}
                        />
                      </Field>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {s.rows.length < 20 && (
          <Button
            type="button"
            variant="secondary"
            className="mt-4"
            onClick={() => setS({ ...s, rows: [...s.rows, newRow("ASSESSMENT", defaultType)] })}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t("care.addStep")}
          </Button>
        )}
      </ProPanel>

      {errors && <Alert tone="danger" title={t("pro.fixErrors")} />}
      {save.isError && <Alert tone="danger" title={apiErrorMessage(t, save.error)} />}

      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending}>
          {t(plan ? "care.resend" : "care.send")}
        </Button>
      </div>
      {leaveDialog}
    </form>
  );
}
