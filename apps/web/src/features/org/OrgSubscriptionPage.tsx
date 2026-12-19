// The organization's monthly subscription (owner only): plan, paid-until date, invoices, and paying them.
import type { OrgSubscriptionDto, PaymentStatus, SubscriptionInvoiceDto } from "@healconnect/shared";
import { Alert, Badge, Button, EmptyState, Skeleton, useToast } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, ReceiptText } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useSearchParams } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { ProHeaderBar, ProPanel } from "../pro/ProLayout";
import { orgKeys } from "./api";
import { useOrgContext } from "./OrgLayout";

const SUB_KEY = ["org-subscription"];

const STATE_TONE = {
  NO_PLAN: "info",
  FIRST_PAYMENT_DUE: "info",
  ACTIVE: "success",
  DUE: "info",
  OVERDUE: "warning",
  PAUSED: "danger",
} as const;

export default function OrgSubscriptionPage() {
  const { t } = useTranslation();
  useSeo(t("orgSub.title"));
  const area = useOrgContext();
  const q = useQuery({
    queryKey: SUB_KEY,
    queryFn: () => api.get<OrgSubscriptionDto>("/org/subscription"),
    enabled: area.role === "OWNER",
  });
  useReturnFromCheckout();
  if (area.role !== "OWNER") return <Navigate to="/org" replace />;
  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgSub.title")} description={t("orgSub.subtitle")} />
      {q.isLoading ? (
        <Skeleton className="h-48" />
      ) : q.isError || !q.data ? (
        <LoadError onRetry={q.refetch} />
      ) : (
        <>
          <StatusPanel sub={q.data} />
          <Invoices sub={q.data} />
        </>
      )}
    </div>
  );
}

/** Back from the checkout page (?ref=…): check the payment and say how it went. */
function useReturnFromCheckout() {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const ref = params.get("ref");
  const done = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!ref || done.current === ref) return;
    done.current = ref;
    api
      .get<{ status: PaymentStatus }>(`/org/subscription/payments/${encodeURIComponent(ref)}`)
      .then((r) => {
        if (r.status === "SUCCESSFUL") toast({ title: t("orgSub.paid"), tone: "success" });
        else if (r.status === "PENDING") toast({ title: t("orgSub.paymentPending") });
        else toast({ title: t("orgSub.paymentFailed"), tone: "error" });
      })
      .catch((e: unknown) => toast({ title: apiErrorMessage(t, e), tone: "error" }))
      .finally(() => {
        void qc.invalidateQueries({ queryKey: SUB_KEY });
        void qc.invalidateQueries({ queryKey: orgKeys.area });
        const next = new URLSearchParams(params);
        next.delete("ref");
        setParams(next, { replace: true });
      });
  }, [ref, params, setParams, qc, t, toast]);
}

function StatusPanel({ sub }: { sub: OrgSubscriptionDto }) {
  const { t } = useTranslation();
  const f = useFormat();
  return (
    <ProPanel title={t("orgSub.statusTitle")} icon={ReceiptText}>
      <Alert tone={STATE_TONE[sub.state]} title={t(`orgSub.state.${sub.state}_title`)}>
        {t(`orgSub.state.${sub.state}`, {
          date: sub.paidUntil ? f.date(sub.paidUntil) : "",
          grace: sub.graceEndsAt ? f.date(sub.graceEndsAt) : "",
        })}
      </Alert>
      {sub.plan && (
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-ink-muted">{t("orgSub.plan")}</dt>
            <dd className="font-semibold text-navy">{sub.plan.name}</dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t("orgSub.monthly")}</dt>
            <dd className="font-semibold text-navy">
              {sub.priceEtb !== null ? f.money(sub.priceEtb, "ETB") : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">{t("orgSub.memberLimit")}</dt>
            <dd className="font-semibold text-navy">{sub.plan.memberLimit ?? t("orgSub.noLimit")}</dd>
          </div>
          {sub.paidUntil && (
            <div>
              <dt className="text-ink-muted">{t("orgSub.paidUntil")}</dt>
              <dd className="font-semibold text-navy">{f.date(sub.paidUntil)}</dd>
            </div>
          )}
        </dl>
      )}
      {sub.balanceEtb > 0 && (
        <p className="mt-4 text-sm text-ink">
          {t("orgSub.balanceNote", { amount: f.money(sub.balanceEtb, "ETB") })}
        </p>
      )}
      <p className="mt-4 text-xs text-ink-muted">{t("orgSub.commissionNote")}</p>
    </ProPanel>
  );
}

const INVOICE_TONE = { OPEN: "warning", PAID: "success", WAIVED: "neutral" } as const;

function Invoices({ sub }: { sub: OrgSubscriptionDto }) {
  const { t } = useTranslation();
  const f = useFormat();
  const toast = useToast();
  const qc = useQueryClient();
  const pay = useMutation({
    mutationFn: (id: string) =>
      api.post<{ checkoutUrl: string | null; status: PaymentStatus }>(
        `/org/subscription/invoices/${id}/pay`,
        {},
      ),
    onSuccess: async (r) => {
      if (r.checkoutUrl) window.location.assign(r.checkoutUrl);
      else {
        await qc.invalidateQueries({ queryKey: SUB_KEY });
        toast({ title: t("orgSub.paid"), tone: "success" });
      }
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const fromBalance = useMutation({
    mutationFn: (id: string) => api.post(`/org/subscription/invoices/${id}/pay-from-balance`, {}),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: SUB_KEY });
      void qc.invalidateQueries({ queryKey: orgKeys.area });
      void qc.invalidateQueries({ queryKey: ["org-earnings"] });
      toast({ title: t("orgSub.paid"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const busy = pay.isPending || fromBalance.isPending;
  const period = (i: SubscriptionInvoiceDto) =>
    i.periodStart && i.periodEnd
      ? t("orgSub.period", { from: f.date(i.periodStart), to: f.date(i.periodEnd) })
      : t("orgSub.firstMonth");
  return (
    <ProPanel title={t("orgSub.invoices")} icon={CreditCard} bodyClassName="p-0">
      {sub.invoices.length === 0 ? (
        <EmptyState
          icon={ReceiptText}
          title={t("orgSub.noInvoices")}
          description={sub.plan ? undefined : t("orgSub.noInvoicesBody")}
          className="py-10"
        />
      ) : (
        <ul className="divide-y divide-line">
          {sub.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-navy">{period(i)}</span>
                <span className="block text-xs text-ink-muted">
                  {i.planName} · {f.money(i.amountEtb, "ETB")}
                  {i.status === "OPEN" && !i.isFirst && ` · ${t("orgSub.dueOn", { date: f.date(i.dueAt) })}`}
                  {i.paidAt &&
                    i.status !== "OPEN" &&
                    ` · ${t("orgSub.settledOn", { date: f.date(i.paidAt) })}`}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <Badge tone={i.overdue ? "danger" : INVOICE_TONE[i.status]}>
                  {i.overdue ? t("orgSub.overdue") : t(`orgSub.invoiceStatus.${i.status}`)}
                </Badge>
                {i.status === "OPEN" && i.amountEtb > 0 && sub.balanceEtb >= i.amountEtb && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="rounded-full"
                    loading={fromBalance.isPending && fromBalance.variables === i.id}
                    disabled={busy}
                    onClick={() => fromBalance.mutate(i.id)}
                  >
                    {t("orgSub.payFromBalance")}
                  </Button>
                )}
                {i.status === "OPEN" && i.amountEtb > 0 && (
                  <Button
                    size="sm"
                    className="rounded-full"
                    loading={pay.isPending && pay.variables === i.id}
                    disabled={busy}
                    onClick={() => pay.mutate(i.id)}
                  >
                    {t("orgSub.pay", { amount: f.money(i.amountEtb, "ETB") })}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </ProPanel>
  );
}
