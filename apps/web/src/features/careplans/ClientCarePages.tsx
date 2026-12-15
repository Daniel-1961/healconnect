// Care plans for clients: "My care" (all plans) and one plan, where the client answers a proposed plan and
// then follows its steps. Assessment scores are never shown here: they are for the professional.
import { type CarePlanDto, type CarePlanItemDto } from "@healconnect/shared";
import { Alert, Avatar, Button, ConfirmDialog, Skeleton, StatusBadge, useToast } from "@healconnect/ui";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookOpen,
  CalendarCheck,
  ChevronRight,
  ClipboardCheck,
  HeartHandshake,
  ListChecks,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { LoadError, Query } from "../../components/Query";
import { api, assetUrl } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { assessmentPath, useMyCarePlan, useMyCarePlans, useRefreshMyCare } from "./api";

const TYPE_ICONS = { SESSION: CalendarCheck, ASSESSMENT: ClipboardCheck, ASSIGNMENT: BookOpen } as const;
const TOOL_TITLE = { PHQ9: "selfHelp.phq9Title", GAD7: "selfHelp.gad7Title" } as const;

const proName = (p: CarePlanDto) =>
  p.professional.title ? `${p.professional.title} ${p.professional.fullName}` : p.professional.fullName;

// ---------------- My care ----------------

export function MyCarePage() {
  const { t } = useTranslation();
  const f = useFormat();
  useSeo(t("care.client.title"));
  const q = useMyCarePlans();
  return (
    <div className="hc-container max-w-3xl space-y-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-navy">{t("care.client.title")}</h1>
        <p className="mt-1 text-ink-muted">{t("care.client.subtitle")}</p>
      </div>
      <Query
        q={q}
        isEmpty={(rows) => rows.length === 0}
        empty={{
          icon: HeartHandshake,
          title: t("care.client.empty"),
          description: t("care.client.emptyBody"),
        }}
      >
        {(rows) => (
          <ul className="space-y-3">
            {rows.map((p) => {
              const next = p.items.find((i) => i.status === "PENDING" || i.status === "MISSED");
              return (
                <li key={p.id}>
                  <Link
                    to={`/care/${p.id}`}
                    className="flex items-center gap-4 border border-line bg-surface p-4 shadow-soft transition-colors hover:bg-teal-soft/40"
                  >
                    <Avatar
                      name={p.professional.fullName}
                      src={assetUrl(p.professional.photoUrl)}
                      size={48}
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-semibold text-navy">
                        {t("care.client.planFrom", { name: proName(p) })}
                      </p>
                      <p className="text-sm text-ink-muted">
                        {p.status === "PROPOSED" && p.expiresAt
                          ? t("care.client.answerBy", { date: f.date(p.expiresAt) })
                          : p.status === "ACTIVE" && next
                            ? t("care.nextStep", {
                                step: t(`care.types.${next.type}`),
                                date: f.date(next.dueAt),
                              })
                            : t("care.progress", p.progress)}
                      </p>
                      <StatusBadge family="carePlan" status={p.status} t={t} />
                    </div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Query>
    </div>
  );
}

// ---------------- One plan ----------------

export function MyCarePlanPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const { id = "" } = useParams();
  const q = useMyCarePlan(id);
  const toast = useToast();
  const refresh = useRefreshMyCare();
  const [asking, setAsking] = React.useState<"changes" | "decline" | null>(null);
  const answer = useMutation({
    mutationFn: ({ kind, text }: { kind: "accept" | "changes" | "decline"; text?: string }) =>
      kind === "accept"
        ? api.post(`/care-plans/${id}/accept`, {})
        : kind === "changes"
          ? api.post(`/care-plans/${id}/request-changes`, { comment: text })
          : api.post(`/care-plans/${id}/decline`, text ? { reason: text } : {}),
    onSuccess: (_d, v) => {
      setAsking(null);
      const done = {
        accept: "care.client.accepted",
        changes: "care.client.changesSent",
        decline: "care.client.declined",
      };
      toast({ title: t(done[v.kind]), tone: "success" });
      refresh();
    },
    onError: (e, v) => v.kind === "accept" && toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const p = q.data;
  useSeo(p ? t("care.client.planFrom", { name: proName(p) }) : t("care.client.title"));

  const back = (
    <Link to="/care" className="inline-flex min-h-touch items-center gap-1 text-sm font-semibold text-teal">
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("care.client.title")}
    </Link>
  );
  if (q.isLoading)
    return (
      <div className="hc-container max-w-3xl py-8">
        <Skeleton className="h-60" />
      </div>
    );
  if (!p)
    return (
      <div className="hc-container max-w-3xl py-8">
        {back}
        <LoadError headingLevel={1} onRetry={q.refetch} />
      </div>
    );

  const name = proName(p);
  const banner = {
    PROPOSED: p.expiresAt && {
      tone: "info",
      text: t("care.client.proposed", { name, date: f.date(p.expiresAt) }),
    },
    CHANGES_REQUESTED: { tone: "info", text: t("care.client.changesRequested", { name }) },
    DECLINED: { tone: "info", text: t("care.client.declinedNote") },
    EXPIRED: { tone: "info", text: t("care.client.expired") },
    COMPLETED: { tone: "success", text: t("care.client.completed") },
    ENDED: { tone: "info", text: t("care.client.endedNote", { name }) },
    ACTIVE: null,
    NO_FOLLOW_UP: null,
  }[p.status] as { tone: "info" | "success"; text: string } | null;

  return (
    <div className="hc-container max-w-3xl space-y-6 py-8">
      {back}
      <header className="flex items-center gap-4 border border-line border-l-4 border-l-teal bg-surface p-5 shadow-soft">
        <Avatar
          name={p.professional.fullName}
          src={assetUrl(p.professional.photoUrl)}
          size={56}
          className="shrink-0"
        />
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl font-bold text-navy">{t("care.client.planFrom", { name })}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <StatusBadge family="carePlan" status={p.status} t={t} />
            {p.status !== "PROPOSED" && p.progress.total > 0 && <span>{t("care.progress", p.progress)}</span>}
          </div>
        </div>
      </header>

      {banner && (
        <Alert tone={banner.tone} title={banner.text}>
          {p.clientComment && ["CHANGES_REQUESTED", "DECLINED"].includes(p.status) && (
            <p className="whitespace-pre-wrap">
              <span className="font-medium">{t("care.client.yourComment")}</span> {p.clientComment}
            </p>
          )}
        </Alert>
      )}

      <section className="border border-line bg-surface p-5 shadow-soft">
        <h2 className="text-sm font-bold uppercase tracking-wider text-navy">
          {t("care.client.fromName", { name })}
        </h2>
        <p className="mt-2 whitespace-pre-wrap text-ink">{p.message}</p>
        {p.goals.length > 0 && (
          <>
            <h3 className="mt-4 font-semibold text-navy">{t("care.goals")}</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-ink">
              {p.goals.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="border border-line bg-surface shadow-soft">
        <h2 className="flex items-center gap-2 border-b border-line px-5 py-3.5 text-sm font-bold uppercase tracking-wider text-navy">
          <ListChecks className="h-4 w-4 text-teal" aria-hidden />
          {t("care.steps")}
        </h2>
        <ul className="divide-y divide-line">
          {p.items.map((i) => (
            <ClientItemRow key={i.id} plan={p} item={i} />
          ))}
        </ul>
      </section>

      {p.status === "PROPOSED" && (
        <section className="space-y-4 border border-teal/30 bg-teal-soft/50 p-5">
          <h2 className="font-semibold text-navy">{t("care.client.answerTitle")}</h2>
          <p className="text-sm text-ink">{t("care.client.consent", { name })}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              loading={answer.isPending && answer.variables?.kind === "accept"}
              onClick={() => answer.mutate({ kind: "accept" })}
            >
              {t("care.client.accept")}
            </Button>
            <Button variant="secondary" onClick={() => setAsking("changes")}>
              {t("care.client.askChanges")}
            </Button>
            <Button variant="ghost" onClick={() => setAsking("decline")}>
              {t("care.client.decline")}
            </Button>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={!!asking}
        onOpenChange={(o) => {
          if (!o) {
            setAsking(null);
            answer.reset();
          }
        }}
        title={t(asking === "decline" ? "care.client.declineTitle" : "care.client.changesTitle")}
        description={t(asking === "decline" ? "care.client.declineBody" : "care.client.changesBody", {
          name,
        })}
        confirmLabel={t(asking === "decline" ? "care.client.decline" : "care.client.sendChanges")}
        cancelLabel={t("common.back")}
        closeLabel={t("common.close")}
        tone={asking === "decline" ? "danger" : "default"}
        reason={
          asking === "decline"
            ? { label: t("care.client.declineReason"), hint: t("care.client.declineHint"), maxLength: 1000 }
            : { label: t("care.client.changesLabel"), required: true, minLength: 1, maxLength: 1000 }
        }
        loading={answer.isPending}
        error={answer.isError ? apiErrorMessage(t, answer.error) : null}
        onConfirm={(text) => asking && answer.mutate({ kind: asking, text })}
      />
    </div>
  );
}

function ClientItemRow({ plan, item: i }: { plan: CarePlanDto; item: CarePlanItemDto }) {
  const { t } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const refresh = useRefreshMyCare();
  const markDone = useMutation({
    mutationFn: () => api.post(`/care-plans/${plan.id}/items/${i.id}/done`, {}),
    onSuccess: () => {
      toast({ title: t("care.client.markedDone"), tone: "success" });
      refresh();
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const Icon = TYPE_ICONS[i.type];
  const open = plan.status === "ACTIVE" && (i.status === "PENDING" || i.status === "MISSED");
  const title =
    i.type === "SESSION"
      ? t("care.client.sessionWith", { name: proName(plan) })
      : i.type === "ASSESSMENT" && i.tool
        ? t(TOOL_TITLE[i.tool])
        : (i.article?.title ?? t("care.types.ASSIGNMENT"));

  return (
    <li className="flex gap-3 px-5 py-4">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-teal" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold text-navy">
            {title}
            {i.type === "SESSION" && i.sessionType && (
              <span className="font-normal text-ink-muted"> · {t(`sessionTypes.${i.sessionType}`)}</span>
            )}
          </p>
          {plan.status !== "PROPOSED" && <StatusBadge family="careItem" status={i.status} t={t} />}
        </div>
        {i.task && <p className="whitespace-pre-wrap text-sm text-ink">{i.task}</p>}
        <p className="text-sm text-ink-muted">
          {i.status === "DONE" && i.completedAt
            ? t("care.doneOn", { date: f.date(i.completedAt) })
            : t("care.due", { date: f.date(i.dueAt) })}
        </p>
        {open && (
          <div className="flex flex-wrap gap-2 pt-1">
            {i.type === "SESSION" && (
              <Button asChild size="sm">
                <Link to={`/book/${plan.professional.slug}${i.sessionType ? `?type=${i.sessionType}` : ""}`}>
                  {t("care.client.book")}
                </Link>
              </Button>
            )}
            {i.type === "ASSESSMENT" && i.tool && (
              <Button asChild size="sm">
                <Link to={assessmentPath(plan.id, i.id, i.tool)}>{t("care.client.start")}</Link>
              </Button>
            )}
            {i.type === "ASSIGNMENT" && (
              <>
                {i.article && (
                  <Button asChild size="sm" variant="secondary">
                    <Link to={`/self-help/${i.article.slug}`}>{t("care.client.read")}</Link>
                  </Button>
                )}
                <Button size="sm" loading={markDone.isPending} onClick={() => markDone.mutate()}>
                  {t("care.client.markDone")}
                </Button>
              </>
            )}
          </div>
        )}
        {i.type === "ASSIGNMENT" && i.article && !open && (
          <Link to={`/self-help/${i.article.slug}`} className="text-sm font-medium text-teal">
            {t("care.client.read")}
          </Link>
        )}
      </div>
    </li>
  );
}
