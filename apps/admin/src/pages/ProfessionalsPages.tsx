// Verification queue, application review (documents side by side) and professional management.
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Input,
  Select,
  Spinner,
  StatusBadge,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { DataTable, fmtDate } from "../components/DataTable";
import { api } from "../lib/api";
import { LoadError } from "../components/Query";
import { errMsg } from "../lib/errors";

interface ProRow {
  id: string;
  fullName: string;
  title: string | null;
  type: string;
  status: string;
  isActive: boolean;
  city: string;
  email: string;
  submittedAt: string | null;
  ratingAvg: number;
  fromPriceEtb: number | null;
  hasPendingChanges: boolean;
}

function useProList(params: Record<string, string | number | undefined>) {
  return useQuery({
    queryKey: ["admin-pros", params],
    queryFn: () =>
      api.get<{ items: ProRow[]; total: number; page: number; pageSize: number }>(
        "/admin/professionals",
        params,
      ),
  });
}

export function VerificationPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [tab, setTab] = React.useState<"new" | "changes" | "info">("new");
  const q = useProList(
    tab === "new"
      ? { status: "PENDING_REVIEW" }
      : tab === "changes"
        ? { changes: "true" }
        : { status: "NEEDS_INFO" },
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("admin.verification")}</h1>
      <div className="flex gap-2">
        {(["new", "changes", "info"] as const).map((k) => (
          <Button key={k} size="sm" variant={tab === k ? "primary" : "secondary"} onClick={() => setTab(k)}>
            {k === "new"
              ? t("admin.application")
              : k === "changes"
                ? t("admin.pendingChanges")
                : t("pro.needsInfoTitle")}
          </Button>
        ))}
      </div>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => q.refetch()}
        emptyTitle={t("admin.queueEmpty")}
        onRowClick={(r) => navigate(`/professionals/${r.id}`)}
        columns={[
          {
            key: "name",
            header: t("admin.name"),
            render: (r) => (
              <span className="font-medium text-navy">{[r.title, r.fullName].filter(Boolean).join(" ")}</span>
            ),
          },
          { key: "type", header: t("admin.type"), render: (r) => t(`types.${r.type}`) },
          { key: "city", header: t("account.city"), render: (r) => r.city },
          {
            key: "submitted",
            header: t("admin.date"),
            render: (r) => (r.submittedAt ? fmtDate(r.submittedAt) : "—"),
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => <StatusBadge family="professional" status={r.status} t={t} />,
          },
        ]}
      />
    </div>
  );
}

export function ProfessionalsListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [search, setSearch] = React.useState("");
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [page, setPage] = React.useState(1);
  const list = useProList({ q: q || undefined, status: status || undefined, page, pageSize: 20 });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("admin.professionals")}</h1>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setQ(search);
        }}
      >
        <Input
          className="max-w-xs"
          placeholder={t("admin.search")}
          aria-label={t("admin.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          value={status}
          onChange={(e) => (setStatus(e.target.value), setPage(1))}
          aria-label={t("admin.status")}
          className="min-w-[180px]"
        >
          <option value="">{t("admin.all")}</option>
          {["APPROVED", "PENDING_REVIEW", "NEEDS_INFO", "REJECTED", "SUSPENDED", "DRAFT"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">
          {t("admin.search")}
        </Button>
      </form>
      <DataTable
        rows={list.data?.items}
        loading={list.isLoading}
        onRetry={() => void list.refetch()}
        error={list.isError}
        page={page}
        total={list.data?.total}
        pageSize={20}
        onPage={setPage}
        onRowClick={(r) => navigate(`/professionals/${r.id}`)}
        columns={[
          {
            key: "name",
            header: t("admin.name"),
            render: (r) => (
              <span className="font-medium text-navy">{[r.title, r.fullName].filter(Boolean).join(" ")}</span>
            ),
          },
          { key: "email", header: t("auth.email"), render: (r) => r.email },
          { key: "type", header: t("admin.type"), render: (r) => t(`types.${r.type}`) },
          {
            key: "fee",
            header: t("profile.fees"),
            render: (r) => (r.fromPriceEtb ? `${r.fromPriceEtb} ETB` : "—"),
          },
          {
            key: "rating",
            header: t("profile.reviews"),
            render: (r) => (r.ratingAvg ? r.ratingAvg.toFixed(1) : "—"),
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => (
              <span className="flex gap-1">
                <StatusBadge family="professional" status={r.status} t={t} />
                {!r.isActive && <Badge tone="neutral">inactive</Badge>}
                {r.hasPendingChanges && <Badge tone="warning">changes</Badge>}
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}

interface ProDetail {
  id: string;
  fullName: string;
  title: string | null;
  type: string;
  status: string;
  isActive: boolean;
  city: string;
  gender: string;
  email: string;
  phone: string;
  bio: string | null;
  yearsExperience: number;
  rejectionReason: string | null;
  pendingChanges: { type?: string; license?: { number: string; issuedBy: string } } | null;
  qualifications: { degree: string; institution: string; year: number }[];
  licenses: { number: string; issuedBy: string; expiresAt: string | null; verifiedAt: string | null }[];
  specializations: { slug: string; name: string }[];
  languages: string[];
  fees: { sessionType: string; durationMinutes: number; priceEtb: number; priceUsd: number }[];
  documents: { id: string; kind: string; fileName: string; mimeType: string; url: string }[];
  completeness: { percent: number; missing: string[] };
  history: {
    id: string;
    decision: string;
    reason: string | null;
    createdAt: string;
    actorEmail: string | null;
  }[];
}

export function ProfessionalDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["admin-pro", id],
    queryFn: () => api.get<ProDetail>(`/admin/professionals/${id}`),
  });
  const [doc, setDoc] = React.useState<string | null>(null);
  const [decision, setDecision] = React.useState<string | null>(null);
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) =>
      api.post(`/admin/professionals/${id}/${path}`, body ?? {}),
    onSuccess: () => {
      setDecision(null);
      void qc.invalidateQueries({ queryKey: ["admin-pro", id] });
      void qc.invalidateQueries({ queryKey: ["admin-pros"] });
      toast({ title: t("common.saved"), tone: "success" });
    },
  });
  const toggleActive = useMutation({
    mutationFn: (isActive: boolean) => api.patch(`/admin/professionals/${id}`, { isActive }),
    onSuccess: () => {
      setDecision(null);
      toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["admin-pro", id] });
      void qc.invalidateQueries({ queryKey: ["admin-pros"] });
    },
  });
  const p = q.data;
  React.useEffect(() => {
    if (p?.documents[0] && !doc) setDoc(p.documents[0].id);
  }, [p, doc]);
  if (!p)
    return q.isError ? (
      <LoadError headingLevel={1} onRetry={q.refetch} />
    ) : (
      <Spinner label={t("common.loading")} className="py-24" />
    );
  const current = p.documents.find((d) => d.id === doc);
  const needsReason = decision === "reject" || decision === "request-info" || decision === "suspend";
  const name = [p.title, p.fullName].filter(Boolean).join(" ");
  // Every decision asks first and says what it does (SAF-11, ADM-03)
  const copy: Record<string, { title: string; body?: string; confirm: string; danger?: boolean }> = {
    approve: {
      title: t("admin.confirmApproveTitle", { name }),
      body: p.pendingChanges ? t("admin.confirmChangeBody") : t("admin.confirmApproveBody"),
      confirm: t("admin.approve"),
    },
    "request-info": { title: t("admin.confirmInfoTitle", { name }), confirm: t("admin.requestInfo") },
    reject: { title: t("admin.confirmRejectTitle", { name }), confirm: t("admin.reject"), danger: true },
    suspend: {
      title: t("admin.confirmSuspendTitle", { name }),
      body: t("admin.confirmSuspendBody"),
      confirm: t("admin.suspend"),
      danger: true,
    },
    reactivate: {
      title: t("admin.confirmReactivateTitle", { name }),
      body: t("admin.confirmReactivateBody"),
      confirm: t("admin.reactivate"),
    },
    deactivate: {
      title: t("admin.confirmDeactivateTitle", { name }),
      body: t("admin.confirmDeactivateBody"),
      confirm: t("admin.deactivate"),
      danger: true,
    },
    activate: {
      title: t("admin.confirmActivateTitle", { name }),
      body: t("admin.confirmActivateBody"),
      confirm: t("admin.activate"),
    },
  };
  const c = decision ? copy[decision] : undefined;
  const running = act.isPending || toggleActive.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">{[p.title, p.fullName].filter(Boolean).join(" ")}</h1>
          <p className="text-ink-muted">
            {t(`types.${p.type}`)} · {p.city} · {p.email} · {p.phone}
          </p>
          <div className="mt-2 flex gap-2">
            <StatusBadge family="professional" status={p.status} t={t} />
            <Badge>{p.completeness.percent}%</Badge>
            {!p.isActive && <Badge tone="neutral">{t("admin.inactive")}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(p.status === "PENDING_REVIEW" || p.status === "NEEDS_INFO" || p.pendingChanges) && (
            <>
              <Button onClick={() => setDecision("approve")}>{t("admin.approve")}</Button>
              <Button variant="secondary" onClick={() => setDecision("request-info")}>
                {t("admin.requestInfo")}
              </Button>
              <Button variant="danger" onClick={() => setDecision("reject")}>
                {t("admin.reject")}
              </Button>
            </>
          )}
          {p.status === "APPROVED" && !p.pendingChanges && (
            <Button variant="secondary" onClick={() => setDecision("suspend")}>
              {t("admin.suspend")}
            </Button>
          )}
          {p.status === "SUSPENDED" && (
            <Button onClick={() => setDecision("reactivate")}>{t("admin.reactivate")}</Button>
          )}
          <Button variant="ghost" onClick={() => setDecision(p.isActive ? "deactivate" : "activate")}>
            {p.isActive ? t("admin.deactivate") : t("admin.activate")}
          </Button>
        </div>
      </div>

      {p.pendingChanges && (
        <Alert tone="warning" title={t("admin.pendingChanges")}>
          {p.pendingChanges.type && (
            <p>
              {t("admin.type")}: {t(`types.${p.type}`)} → {t(`types.${p.pendingChanges.type}`)}
            </p>
          )}
          {p.pendingChanges.license && (
            <p>
              {t("pro.licenseNumber")}: {p.licenses[0]?.number ?? "—"} → {p.pendingChanges.license.number} (
              {p.pendingChanges.license.issuedBy})
            </p>
          )}
        </Alert>
      )}

      {/* Application and documents side by side */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="font-semibold text-navy">{t("admin.application")}</h2>
          <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-ink-muted">{t("pro.licenseNumber")}</dt>
            <dd>
              {p.licenses
                .map((l) => `${l.number} · ${l.issuedBy}${l.expiresAt ? ` · ${l.expiresAt}` : ""}`)
                .join("; ") || "—"}
            </dd>
            <dt className="text-ink-muted">{t("profile.education")}</dt>
            <dd>
              {p.qualifications.map((q2) => `${q2.degree}, ${q2.institution} (${q2.year})`).join("; ") || "—"}
            </dd>
            <dt className="text-ink-muted">{t("pro.yearsExperience")}</dt>
            <dd>{p.yearsExperience}</dd>
            <dt className="text-ink-muted">{t("profile.specializations")}</dt>
            <dd>{p.specializations.map((s) => s.name).join(", ") || "—"}</dd>
            <dt className="text-ink-muted">{t("profile.languages")}</dt>
            <dd>{p.languages.map((l) => t(`languages.${l}`)).join(", ")}</dd>
            <dt className="text-ink-muted">{t("profile.fees")}</dt>
            <dd>
              {p.fees
                .map(
                  (f) =>
                    `${t(`sessionTypes.${f.sessionType}`)} ${f.durationMinutes}m: ${f.priceEtb} ETB / $${f.priceUsd}`,
                )
                .join("; ") || "—"}
            </dd>
          </dl>
          {p.bio && <p className="whitespace-pre-line rounded-lg bg-page p-3 text-sm">{p.bio}</p>}
          {p.completeness.missing.length > 0 && (
            <Alert tone="warning" title={t("pro.missingTitle")}>
              {p.completeness.missing
                .map((m) => t(`pro.steps.${m === "id" ? "license" : m}`))
                .filter((v, i, a) => a.indexOf(v) === i)
                .join(", ")}
            </Alert>
          )}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-navy">{t("admin.history")}</h3>
            <ul className="space-y-1 text-sm">
              {p.history.map((h) => (
                <li key={h.id} className="text-ink-muted">
                  {fmtDate(h.createdAt)} · <span className="font-medium text-ink">{h.decision}</span>{" "}
                  {h.actorEmail ? `· ${h.actorEmail}` : ""} {h.reason ? `· “${h.reason}”` : ""}
                </li>
              ))}
            </ul>
          </div>
        </Card>
        <Card className="flex min-h-[500px] flex-col">
          <h2 className="font-semibold text-navy">{t("admin.documents")}</h2>
          {p.documents.length === 0 ? (
            <p className="mt-2 text-ink-muted">{t("admin.noDocuments")}</p>
          ) : (
            <>
              <div className="mt-2 flex flex-wrap gap-2">
                {p.documents.map((d) => (
                  <Button
                    key={d.id}
                    size="sm"
                    variant={d.id === doc ? "primary" : "secondary"}
                    onClick={() => setDoc(d.id)}
                  >
                    <FileText className="h-4 w-4" aria-hidden />
                    {d.kind}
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
                      alt={current.kind}
                      className="max-h-[520px] w-full rounded-lg border border-line object-contain"
                    />
                  )}
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={!!decision}
        onOpenChange={(o) => {
          if (!o && !running) {
            setDecision(null);
            act.reset();
            toggleActive.reset();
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
            ? { label: t("admin.reason"), required: true, minLength: 3, maxLength: 1000 }
            : undefined
        }
        loading={running}
        error={act.isError ? errMsg(act.error) : toggleActive.isError ? errMsg(toggleActive.error) : null}
        onConfirm={(reason) => {
          if (decision === "activate" || decision === "deactivate")
            toggleActive.mutate(decision === "activate");
          else if (decision) act.mutate({ path: decision, body: needsReason ? { reason } : {} });
        }}
      />
    </div>
  );
}
