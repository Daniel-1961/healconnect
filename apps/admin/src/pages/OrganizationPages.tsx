// Organizations: review queue and application review with documents side by side. Decisions: approve, ask
// for more, reject, suspend, reactivate. Each asks first. The subscription (plan, price, invoices) is below.
import type { AdminOrganizationDetail, AdminOrganizationRow } from "@healconnect/shared";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Input,
  Spinner,
  StatusBadge,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { DataTable, fmtDate } from "../components/DataTable";
import { LoadError } from "../components/Query";
import { api } from "../lib/api";
import { errMsg } from "../lib/errors";
import { OrgSubscriptionCard } from "./SubscriptionPages";

const TABS = {
  waiting: "PENDING_REVIEW",
  info: "NEEDS_INFO",
  approved: "APPROVED",
  suspended: "SUSPENDED",
  rejected: "REJECTED",
  all: undefined,
} as const;
type Tab = keyof typeof TABS;

export function OrganizationsAdminPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as Tab) in TABS ? (params.get("tab") as Tab) : "waiting";
  const [search, setSearch] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  React.useEffect(() => setPage(1), [tab, query]);
  const q = useQuery({
    queryKey: ["admin-orgs", tab, query, page],
    queryFn: () =>
      api.get<{ items: AdminOrganizationRow[]; total: number; page: number; pageSize: number }>(
        "/admin/organizations",
        { status: TABS[tab], q: query || undefined, page },
      ),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-navy">{t("orgAdmin.title")}</h1>
        <p className="text-sm text-ink-muted">{t("orgAdmin.subtitle")}</p>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("orgAdmin.title")}>
        {(Object.keys(TABS) as Tab[]).map((k) => (
          <Button
            key={k}
            role="tab"
            aria-selected={tab === k}
            size="sm"
            variant={tab === k ? "primary" : "secondary"}
            onClick={() => setParams(k === "waiting" ? {} : { tab: k }, { replace: true })}
          >
            {t(`orgAdmin.tabs.${k}`)}
          </Button>
        ))}
      </div>
      <form
        className="flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(search.trim());
        }}
      >
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("orgAdmin.search")}
          aria-label={t("orgAdmin.search")}
        />
        <Button type="submit" variant="secondary">
          {t("common.search")}
        </Button>
      </form>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => q.refetch()}
        emptyTitle={tab === "waiting" ? t("orgAdmin.queueEmpty") : t("orgAdmin.empty")}
        onRowClick={(r) => navigate(`/organizations/${r.id}`)}
        columns={[
          {
            key: "name",
            header: t("admin.name"),
            render: (r) => <span className="font-medium text-navy">{r.name}</span>,
          },
          {
            key: "owner",
            header: t("orgAdmin.owner"),
            render: (r) => (
              <span>
                {r.ownerName}
                {r.ownerEmail && <span className="block text-xs text-ink-muted">{r.ownerEmail}</span>}
              </span>
            ),
          },
          { key: "docs", header: t("admin.documents"), render: (r) => r.documentCount },
          {
            key: "submitted",
            header: t("orgAdmin.submitted"),
            render: (r) => (r.submittedAt ? fmtDate(r.submittedAt) : "—"),
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => <StatusBadge family="professional" status={r.status} t={t} />,
          },
        ]}
      />
      {pages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            {t("orgAdmin.previous")}
          </Button>
          <span className="text-ink-muted">{t("orgAdmin.pageOf", { page, pages })}</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={page >= pages}
            onClick={() => setPage((p) => p + 1)}
          >
            {t("common.next")}
          </Button>
        </div>
      )}
    </div>
  );
}

type Decision = "approve" | "request-info" | "reject" | "suspend" | "reactivate";

export function OrganizationDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["admin-org", id],
    queryFn: () => api.get<AdminOrganizationDetail>(`/admin/organizations/${id}`),
  });
  const [doc, setDoc] = React.useState<string | null>(null);
  const [decision, setDecision] = React.useState<Decision | null>(null);
  // Suspending keeps booked sessions unless the admin chooses to cancel them with a full refund (stage O7)
  const [cancelUpcoming, setCancelUpcoming] = React.useState(false);
  const act = useMutation({
    mutationFn: ({ d, reason }: { d: Decision; reason?: string }) =>
      api.post<{ cancelled?: number }>(`/admin/organizations/${id}/${d}`, {
        ...(reason ? { reason } : {}),
        ...(d === "suspend" && cancelUpcoming ? { cancelUpcoming: true } : {}),
      }),
    onSuccess: (r) => {
      if (r?.cancelled)
        toast({ title: t("orgAdmin.cancelledSessions", { count: r.cancelled }), tone: "success" });
      setDecision(null);
      setCancelUpcoming(false);
      void qc.invalidateQueries({ queryKey: ["admin-org", id] });
      void qc.invalidateQueries({ queryKey: ["admin-orgs"] });
      toast({ title: t("common.saved"), tone: "success" });
    },
  });
  const o = q.data;
  React.useEffect(() => {
    if (o?.documents[0] && !doc) setDoc(o.documents[0].id);
  }, [o, doc]);
  if (!o)
    return q.isError ? (
      <LoadError headingLevel={1} onRetry={q.refetch} />
    ) : (
      <Spinner label={t("common.loading")} className="py-24" />
    );

  const current = o.documents.find((d) => d.id === doc);
  const needsReason = decision === "reject" || decision === "request-info" || decision === "suspend";
  const copy: Record<Decision, { title: string; body: string; confirm: string; danger?: boolean }> = {
    approve: {
      title: t("orgAdmin.approveTitle", { name: o.name }),
      body: t("orgAdmin.approveBody"),
      confirm: t("admin.approve"),
    },
    "request-info": {
      title: t("orgAdmin.infoTitle", { name: o.name }),
      body: t("orgAdmin.infoBody"),
      confirm: t("admin.requestInfo"),
    },
    reject: {
      title: t("orgAdmin.rejectTitle", { name: o.name }),
      body: t("orgAdmin.rejectBody"),
      confirm: t("admin.reject"),
      danger: true,
    },
    suspend: {
      title: t("orgAdmin.suspendTitle", { name: o.name }),
      body: t("orgAdmin.suspendBody"),
      confirm: t("admin.suspend"),
      danger: true,
    },
    reactivate: {
      title: t("orgAdmin.reactivateTitle", { name: o.name }),
      body: t("orgAdmin.reactivateBody"),
      confirm: t("admin.reactivate"),
    },
  };
  const c = decision ? copy[decision] : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">{o.name}</h1>
          <p className="text-sm text-ink-muted">
            {t("orgAdmin.ownedBy", { name: o.owner.fullName })}
            {o.owner.email ? ` · ${o.owner.email}` : ""}
          </p>
          <div className="mt-2 flex gap-2">
            <StatusBadge family="professional" status={o.status} t={t} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {o.status === "PENDING_REVIEW" && (
            <>
              <Button onClick={() => setDecision("approve")}>{t("admin.approve")}</Button>
              <Button variant="secondary" onClick={() => setDecision("request-info")}>
                {t("admin.requestInfo")}
              </Button>
            </>
          )}
          {(o.status === "PENDING_REVIEW" || o.status === "NEEDS_INFO") && (
            <Button variant="danger" onClick={() => setDecision("reject")}>
              {t("admin.reject")}
            </Button>
          )}
          {o.status === "APPROVED" && (
            <Button variant="secondary" onClick={() => setDecision("suspend")}>
              {t("admin.suspend")}
            </Button>
          )}
          {o.status === "SUSPENDED" && (
            <Button onClick={() => setDecision("reactivate")}>{t("admin.reactivate")}</Button>
          )}
        </div>
      </div>

      {o.owner.status !== "APPROVED" && (
        <Alert tone="warning">{t("orgAdmin.ownerNotApproved", { status: o.owner.status })}</Alert>
      )}
      {o.reviewNote && o.status !== "APPROVED" && (
        <Alert tone={o.status === "NEEDS_INFO" ? "info" : "warning"} title={t("orgAdmin.lastNote")}>
          {o.reviewNote}
        </Alert>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="font-semibold text-navy">{t("admin.application")}</h2>
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-ink-muted">{t("orgAdmin.owner")}</dt>
            <dd>
              <Link to={`/professionals/${o.owner.professionalId}`} className="text-teal underline">
                {o.owner.fullName}
              </Link>
            </dd>
            <dt className="text-ink-muted">{t("profile.languages")}</dt>
            <dd>{o.languages.map((l) => t(`languages.${l}`)).join(", ") || "—"}</dd>
            <dt className="text-ink-muted">{t("orgAdmin.phone")}</dt>
            <dd>{o.phone ?? "—"}</dd>
            <dt className="text-ink-muted">{t("orgAdmin.email")}</dt>
            <dd>{o.email ?? "—"}</dd>
            <dt className="text-ink-muted">{t("orgAdmin.payout")}</dt>
            <dd>
              {o.payout
                ? `${t(`org.method.${o.payout.method}`)} · ${o.payout.accountName} · ${o.payout.accountNumberMasked}${
                    o.payout.bankName ? ` · ${o.payout.bankName}` : ""
                  }`
                : "—"}
            </dd>
            <dt className="text-ink-muted">{t("orgAdmin.submitted")}</dt>
            <dd>{o.submittedAt ? fmtDate(o.submittedAt) : "—"}</dd>
          </dl>
          {o.description && (
            <p className="whitespace-pre-line rounded-lg bg-page p-3 text-sm">{o.description}</p>
          )}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-navy">{t("admin.history")}</h3>
            <ul className="space-y-1 text-sm">
              {o.history.map((h) => (
                <li key={h.id} className="text-ink-muted">
                  {fmtDate(h.createdAt)} ·{" "}
                  <span className="font-medium text-ink">
                    {t(`orgAdmin.decisions.${h.decision}`, { defaultValue: h.decision })}
                  </span>{" "}
                  {h.actorEmail ? `· ${h.actorEmail}` : ""} {h.reason ? `· “${h.reason}”` : ""}
                </li>
              ))}
            </ul>
          </div>
        </Card>
        <Card className="flex min-h-[500px] flex-col">
          <h2 className="font-semibold text-navy">{t("admin.documents")}</h2>
          <p className="text-xs text-ink-muted">{t("orgAdmin.documentsHint")}</p>
          {o.documents.length === 0 ? (
            <p className="mt-2 text-ink-muted">{t("admin.noDocuments")}</p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap gap-2">
                {o.documents.map((d) => (
                  <Button
                    key={d.id}
                    size="sm"
                    variant={d.id === doc ? "primary" : "secondary"}
                    onClick={() => setDoc(d.id)}
                  >
                    <FileText className="h-4 w-4" aria-hidden />
                    {t(`org.kinds.${d.kind}`)}
                  </Button>
                ))}
              </div>
              {current && (
                <div className="mt-3 flex flex-1 flex-col">
                  <a
                    href={current.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mb-2 inline-flex items-center gap-1 text-sm text-teal"
                  >
                    {current.fileName} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </a>
                  {current.mimeType === "application/pdf" ? (
                    <iframe
                      title={current.fileName}
                      src={current.url}
                      className="min-h-[420px] w-full flex-1 rounded-lg border border-line"
                    />
                  ) : (
                    <img
                      src={current.url}
                      alt={current.fileName}
                      className="max-h-[520px] w-full rounded-lg border border-line object-contain"
                    />
                  )}
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      {o.status !== "DRAFT" && (
        <OrgSubscriptionCard orgId={o.id} approved={o.status === "APPROVED" || o.status === "SUSPENDED"} />
      )}

      <ConfirmDialog
        open={!!decision}
        onOpenChange={(open) => {
          if (!open && !act.isPending) {
            setDecision(null);
            setCancelUpcoming(false);
            act.reset();
          }
        }}
        title={c?.title ?? ""}
        description={c?.body}
        confirmLabel={c?.confirm ?? t("common.submit")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone={c?.danger ? "danger" : "default"}
        reason={
          needsReason
            ? {
                label: t("admin.reason"),
                hint: t("orgAdmin.reasonHint"),
                required: true,
                minLength: 3,
                maxLength: 1000,
              }
            : undefined
        }
        loading={act.isPending}
        error={act.isError ? errMsg(act.error) : null}
        onConfirm={(reason) => decision && act.mutate({ d: decision, reason: reason || undefined })}
      >
        {decision === "suspend" && (
          <div className="space-y-1">
            <p className="text-sm text-ink">
              {t("orgAdmin.upcomingSessions", { count: o.upcomingSessions })}
            </p>
            {o.upcomingSessions > 0 && (
              <Checkbox
                checked={cancelUpcoming}
                onCheckedChange={(v) => setCancelUpcoming(v === true)}
                label={t("orgAdmin.cancelUpcoming")}
              />
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
