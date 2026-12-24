// Organizations, stage O3: subscription plans, invoices across organizations, and one organization's plan,
// price and invoices (shown on its page). Marking paid and waiving each ask for a note first.
import {
  fmtMoney,
  type AdminInvoiceRow,
  type OrgSubscriptionDto,
  type SubscriptionInvoiceDto,
  type SubscriptionPlanDto,
} from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Select,
  Switch,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { DataTable, fmtDate } from "../components/DataTable";
import { api } from "../lib/api";
import { errMsg } from "../lib/errors";

const etb = (n: number) => fmtMoney(n, "ETB");
const PLANS_KEY = ["admin-sub-plans"];

export const usePlans = () =>
  useQuery({
    queryKey: PLANS_KEY,
    queryFn: () => api.get<SubscriptionPlanDto[]>("/admin/subscription-plans"),
  });

// ---------- Plans ----------

interface PlanDraft {
  id?: string;
  name: string;
  price: string;
  limit: string;
  isActive: boolean;
}
const emptyDraft: PlanDraft = { name: "", price: "", limit: "", isActive: true };

export function SubscriptionPlansPage() {
  const { t } = useTranslation();
  const q = usePlans();
  const [draft, setDraft] = React.useState<PlanDraft | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">{t("subAdmin.plansTitle")}</h1>
          <p className="text-sm text-ink-muted">{t("subAdmin.plansSubtitle")}</p>
        </div>
        <Button onClick={() => setDraft(emptyDraft)}>{t("subAdmin.newPlan")}</Button>
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => q.refetch()}
        emptyTitle={t("subAdmin.noPlans")}
        onRowClick={(p) =>
          setDraft({
            id: p.id,
            name: p.name,
            price: String(p.monthlyPriceEtb),
            limit: p.memberLimit ? String(p.memberLimit) : "",
            isActive: p.isActive,
          })
        }
        columns={[
          {
            key: "name",
            header: t("admin.name"),
            render: (p) => <span className="font-medium text-navy">{p.name}</span>,
          },
          { key: "price", header: t("subAdmin.monthly"), render: (p) => etb(p.monthlyPriceEtb) },
          {
            key: "limit",
            header: t("subAdmin.memberLimit"),
            render: (p) => p.memberLimit ?? t("subAdmin.noLimit"),
          },
          { key: "orgs", header: t("subAdmin.organizations"), render: (p) => p.organizationCount },
          {
            key: "active",
            header: t("admin.status"),
            render: (p) => (
              <Badge tone={p.isActive ? "success" : "neutral"}>
                {p.isActive ? t("subAdmin.active") : t("subAdmin.off")}
              </Badge>
            ),
          },
        ]}
      />
      {draft && <PlanDialog draft={draft} onClose={() => setDraft(null)} />}
    </div>
  );
}

function PlanDialog({ draft, onClose }: { draft: PlanDraft; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [d, setD] = React.useState(draft);
  const [touched, setTouched] = React.useState(false);
  const price = Number(d.price);
  const limit = d.limit.trim() ? Number(d.limit) : null;
  const errors = {
    name: d.name.trim().length < 2 ? t("validation.required") : undefined,
    price:
      d.price.trim() === "" || !Number.isInteger(price) || price < 0 ? t("subAdmin.priceRule") : undefined,
    limit: limit !== null && (!Number.isInteger(limit) || limit < 1) ? t("subAdmin.limitRule") : undefined,
  };
  const save = useMutation({
    mutationFn: () => {
      const body = { name: d.name.trim(), monthlyPriceEtb: price, memberLimit: limit, isActive: d.isActive };
      return d.id
        ? api.put<SubscriptionPlanDto[]>(`/admin/subscription-plans/${d.id}`, body)
        : api.post<SubscriptionPlanDto[]>("/admin/subscription-plans", body);
    },
    onSuccess: (plans) => {
      qc.setQueryData(PLANS_KEY, plans);
      toast({ title: t("common.saved"), tone: "success" });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={d.id ? t("subAdmin.editPlan") : t("subAdmin.newPlan")}
      description={d.id ? t("subAdmin.editPlanHint") : undefined}
      closeLabel={t("common.close")}
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (!errors.name && !errors.price && !errors.limit) save.mutate();
        }}
      >
        <Field label={t("admin.name")} error={touched ? errors.name : undefined}>
          <Input value={d.name} maxLength={60} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </Field>
        <Field label={t("subAdmin.monthlyEtb")} error={touched ? errors.price : undefined}>
          <Input
            inputMode="numeric"
            value={d.price}
            onChange={(e) => setD({ ...d, price: e.target.value.replace(/\D/g, "") })}
          />
        </Field>
        <Field
          label={t("subAdmin.memberLimit")}
          hint={t("subAdmin.memberLimitHint")}
          optionalLabel={t("common.optional")}
          error={touched ? errors.limit : undefined}
        >
          <Input
            inputMode="numeric"
            value={d.limit}
            onChange={(e) => setD({ ...d, limit: e.target.value.replace(/\D/g, "") })}
          />
        </Field>
        <Switch
          checked={d.isActive}
          onCheckedChange={(v: boolean) => setD({ ...d, isActive: v })}
          label={t("subAdmin.active")}
          description={t("subAdmin.activeHint")}
        />
        {save.isError && <Alert tone="danger">{errMsg(save.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={save.isPending}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------- Invoice actions (shared by the invoices page and an organization's page) ----------

type InvoiceAction = { invoice: SubscriptionInvoiceDto; action: "mark-paid" | "waive" };

function InvoiceActionDialog({
  target,
  onClose,
  onDone,
}: {
  target: InvoiceAction | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const act = useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: string; note: string }) =>
      api.post(`/admin/subscription-invoices/${id}/${action}`, { note }),
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      onDone();
      onClose();
    },
  });
  const waive = target?.action === "waive";
  return (
    <ConfirmDialog
      open={!!target}
      onOpenChange={(o) => {
        if (!o && !act.isPending) {
          act.reset();
          onClose();
        }
      }}
      title={waive ? t("subAdmin.waiveTitle") : t("subAdmin.markPaidTitle")}
      description={
        target
          ? t(waive ? "subAdmin.waiveBody" : "subAdmin.markPaidBody", {
              amount: etb(target.invoice.amountEtb),
            })
          : undefined
      }
      confirmLabel={waive ? t("subAdmin.waive") : t("subAdmin.markPaid")}
      cancelLabel={t("common.cancel")}
      closeLabel={t("common.close")}
      reason={{
        label: waive ? t("subAdmin.waiveNote") : t("subAdmin.paidNote"),
        required: true,
        minLength: 3,
        maxLength: 300,
      }}
      loading={act.isPending}
      error={act.isError ? errMsg(act.error) : null}
      onConfirm={(note) => target && act.mutate({ id: target.invoice.id, action: target.action, note })}
    />
  );
}

function InvoiceStatus({ i }: { i: SubscriptionInvoiceDto }) {
  const { t } = useTranslation();
  if (i.overdue) return <Badge tone="danger">{t("subAdmin.overdue")}</Badge>;
  const tone = i.status === "PAID" ? "success" : i.status === "WAIVED" ? "neutral" : "warning";
  return <Badge tone={tone}>{t(`subAdmin.invoiceStatus.${i.status}`)}</Badge>;
}

function periodText(t: (k: string, o?: Record<string, unknown>) => string, i: SubscriptionInvoiceDto) {
  return i.periodStart && i.periodEnd
    ? `${fmtDate(i.periodStart)} – ${fmtDate(i.periodEnd)}`
    : t("subAdmin.firstMonth");
}

// ---------- All invoices ----------

const INVOICE_TABS = ["open", "overdue", "paid", "waived", "all"] as const;
type InvoiceTab = (typeof INVOICE_TABS)[number];

export function SubscriptionInvoicesPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab: InvoiceTab = (INVOICE_TABS as readonly string[]).includes(params.get("tab") ?? "")
    ? (params.get("tab") as InvoiceTab)
    : "open";
  const [page, setPage] = React.useState(1);
  React.useEffect(() => setPage(1), [tab]);
  const q = useQuery({
    queryKey: ["admin-sub-invoices", tab, page],
    queryFn: () =>
      api.get<{ items: AdminInvoiceRow[]; total: number; page: number; pageSize: number }>(
        "/admin/subscription-invoices",
        { status: tab, page },
      ),
  });
  const [target, setTarget] = React.useState<InvoiceAction | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-navy">{t("subAdmin.invoicesTitle")}</h1>
          <p className="text-sm text-ink-muted">{t("subAdmin.invoicesSubtitle")}</p>
        </div>
        <Button asChild variant="secondary">
          <Link to="/subscription-plans">{t("subAdmin.plansTitle")}</Link>
        </Button>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("subAdmin.invoicesTitle")}>
        {INVOICE_TABS.map((k) => (
          <Button
            key={k}
            role="tab"
            aria-selected={tab === k}
            size="sm"
            variant={tab === k ? "primary" : "secondary"}
            onClick={() => setParams(k === "open" ? {} : { tab: k }, { replace: true })}
          >
            {t(`subAdmin.tabs.${k}`)}
          </Button>
        ))}
      </div>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => q.refetch()}
        emptyTitle={t("subAdmin.noInvoices")}
        page={page}
        total={q.data?.total}
        pageSize={q.data?.pageSize}
        onPage={setPage}
        onRowClick={(r) => navigate(`/organizations/${r.organization.id}`)}
        columns={[
          {
            key: "org",
            header: t("subAdmin.organization"),
            render: (r) => <span className="font-medium text-navy">{r.organization.name}</span>,
          },
          { key: "period", header: t("subAdmin.period"), render: (r) => periodText(t, r) },
          { key: "amount", header: t("subAdmin.amount"), render: (r) => etb(r.amountEtb) },
          {
            key: "due",
            header: t("subAdmin.due"),
            render: (r) => (r.isFirst ? "—" : fmtDate(r.dueAt)),
          },
          { key: "status", header: t("admin.status"), render: (r) => <InvoiceStatus i={r} /> },
          {
            key: "actions",
            header: "",
            render: (r) =>
              r.status === "OPEN" ? (
                <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setTarget({ invoice: r, action: "mark-paid" })}
                  >
                    {t("subAdmin.markPaid")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setTarget({ invoice: r, action: "waive" })}
                  >
                    {t("subAdmin.waive")}
                  </Button>
                </span>
              ) : (
                <span className="text-xs text-ink-muted">{r.note ?? r.paidVia ?? ""}</span>
              ),
          },
        ]}
      />
      <InvoiceActionDialog
        target={target}
        onClose={() => setTarget(null)}
        onDone={() => void qc.invalidateQueries({ queryKey: ["admin-sub-invoices"] })}
      />
    </div>
  );
}

// ---------- One organization (on its page) ----------

export function OrgSubscriptionCard({ orgId, approved }: { orgId: string; approved: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["admin-org-sub", orgId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<OrgSubscriptionDto>(`/admin/organizations/${orgId}/subscription`),
  });
  const plans = usePlans();
  const [planId, setPlanId] = React.useState<string>("");
  const [custom, setCustom] = React.useState("");
  const [target, setTarget] = React.useState<InvoiceAction | null>(null);
  const serverKey = q.data ? `${q.data.plan?.id ?? ""}|${q.data.customMonthlyPriceEtb ?? ""}` : null;
  React.useEffect(() => {
    if (!serverKey) return;
    const [p, c] = serverKey.split("|");
    setPlanId(p ?? "");
    setCustom(c ?? "");
  }, [serverKey]);
  const save = useMutation({
    mutationFn: () =>
      api.put<OrgSubscriptionDto>(`/admin/organizations/${orgId}/subscription`, {
        planId: planId || null,
        customMonthlyPriceEtb: custom.trim() === "" ? null : Number(custom),
      }),
    onSuccess: (s) => {
      qc.setQueryData(key, s);
      void qc.invalidateQueries({ queryKey: PLANS_KEY });
      toast({ title: t("common.saved"), tone: "success" });
    },
  });
  const s = q.data;
  if (!s) return null;
  const dirty = serverKey !== `${planId}|${custom}`;
  const options = (plans.data ?? []).filter((p) => p.isActive || p.id === s.plan?.id);
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-navy">{t("subAdmin.subscription")}</h2>
        <Badge
          tone={
            s.state === "PAUSED"
              ? "danger"
              : s.state === "OVERDUE"
                ? "warning"
                : s.state === "ACTIVE"
                  ? "success"
                  : "neutral"
          }
        >
          {t(`subAdmin.state.${s.state}`)}
        </Badge>
      </div>
      {!approved && <p className="text-xs text-ink-muted">{t("subAdmin.beforeApproval")}</p>}
      <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
        <Field label={t("subAdmin.plan")}>
          <Select value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">{t("subAdmin.noPlan")}</option>
            {options.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {etb(p.monthlyPriceEtb)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("subAdmin.customPrice")} optionalLabel={t("common.optional")}>
          <Input
            inputMode="numeric"
            value={custom}
            onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))}
          />
        </Field>
        <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
          {t("common.save")}
        </Button>
      </div>
      {save.isError && <Alert tone="danger">{errMsg(save.error)}</Alert>}
      <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-ink-muted">{t("subAdmin.monthly")}</dt>
        <dd>{s.priceEtb !== null ? etb(s.priceEtb) : "—"}</dd>
        <dt className="text-ink-muted">{t("subAdmin.paidUntil")}</dt>
        <dd>{s.paidUntil ? fmtDate(s.paidUntil) : "—"}</dd>
        {s.graceEndsAt && (
          <>
            <dt className="text-ink-muted">{t("subAdmin.pausesOn")}</dt>
            <dd>{fmtDate(s.graceEndsAt)}</dd>
          </>
        )}
      </dl>
      {s.invoices.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line text-sm">
          {s.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>
                <span className="font-medium text-navy">{periodText(t, i)}</span>
                <span className="block text-xs text-ink-muted">
                  {i.planName} · {etb(i.amountEtb)}
                  {i.note ? ` · “${i.note}”` : ""}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <InvoiceStatus i={i} />
                {i.status === "OPEN" && (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setTarget({ invoice: i, action: "mark-paid" })}
                    >
                      {t("subAdmin.markPaid")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setTarget({ invoice: i, action: "waive" })}
                    >
                      {t("subAdmin.waive")}
                    </Button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-ink-muted">
        <Link to="/subscription-plans" className="text-teal underline">
          {t("subAdmin.plansTitle")}
        </Link>
      </p>
      <InvoiceActionDialog
        target={target}
        onClose={() => setTarget(null)}
        onDone={() => void qc.invalidateQueries({ queryKey: key })}
      />
    </Card>
  );
}
