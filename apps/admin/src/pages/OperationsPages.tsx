// Payments (transactions, refunds, payouts), bookings, clients, reviews moderation.
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Select,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Star } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { DataTable, fmtDate } from "../components/DataTable";
import { api } from "../lib/api";
import { downloadFile } from "../lib/download";
import { errMsg } from "../lib/errors";

type Paged<T> = { items: T[]; total: number; page: number; pageSize: number };
const money = (a: number, c: string) => (c === "USD" ? `$${a}` : `${a.toLocaleString()} ETB`);

// ---------- Payments ----------
interface PaymentRow {
  id: string;
  reference: string;
  amount: number;
  currency: string;
  status: string;
  provider: string;
  method: string | null;
  refundedAmount: number;
  createdAt: string;
  clientNickname: string;
  bookingId: string | null;
  isPackage: boolean;
  commissionPercent: number | null;
  commissionAmount: number | null;
  payeeAmount: number | null;
  payeeIsOrganization: boolean;
}

export function PaymentsPage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("admin.payments")}</h1>
      <Tabs defaultValue="tx">
        <TabsList>
          <TabsTrigger value="tx">{t("admin.payments")}</TabsTrigger>
          <TabsTrigger value="refunds">{t("admin.refunds")}</TabsTrigger>
          <TabsTrigger value="payouts">{t("admin.payouts")}</TabsTrigger>
        </TabsList>
        <TabsContent value="tx">
          <Transactions />
        </TabsContent>
        <TabsContent value="refunds">
          <Refunds />
        </TabsContent>
        <TabsContent value="payouts">
          <Payouts />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Transactions() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [params] = useSearchParams();
  const [f, setF] = React.useState({
    q: "",
    status: params.get("status") ?? "",
    method: "",
    from: "",
    to: "",
  });
  const [applied, setApplied] = React.useState(f);
  const [page, setPage] = React.useState(1);
  const [refund, setRefund] = React.useState<PaymentRow | null>(null);
  const [amount, setAmount] = React.useState("");
  const [reason, setReason] = React.useState("");
  const query = Object.fromEntries(Object.entries(applied).filter(([, v]) => v));
  const q = useQuery({
    queryKey: ["admin-payments", query, page],
    queryFn: () => api.get<Paged<PaymentRow>>("/admin/payments", { ...query, page, pageSize: 25 }),
  });
  const doRefund = useMutation({
    mutationFn: () => api.post(`/admin/payments/${refund!.id}/refund`, { amount: Number(amount), reason }),
    onSuccess: () => {
      setRefund(null);
      void qc.invalidateQueries({ queryKey: ["admin-payments"] });
      void qc.invalidateQueries({ queryKey: ["admin-refunds"] });
      toast({ title: t("common.saved"), tone: "success" });
    },
    // A refund the provider refused comes back as an error with its reason (ADM-01), never as "saved"
    onError: (e) => {
      setRefund(null);
      void qc.invalidateQueries({ queryKey: ["admin-refunds"] });
      toast({ title: errMsg(e), tone: "error" });
    },
  });
  const exportCsv = useMutation({
    mutationFn: () =>
      downloadFile(
        "/admin/payments/export.csv",
        `healconnect-revenue-${new Date().toISOString().slice(0, 10)}.csv`,
        query as Record<string, string>,
      ),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(f);
        }}
      >
        <Input
          className="max-w-[220px]"
          placeholder={t("admin.reference")}
          aria-label={t("admin.reference")}
          value={f.q}
          onChange={(e) => setF({ ...f, q: e.target.value })}
        />
        <Select
          aria-label={t("admin.status")}
          value={f.status}
          onChange={(e) => setF({ ...f, status: e.target.value })}
          className="min-w-[170px]"
        >
          <option value="">{t("admin.all")}</option>
          {["PENDING", "SUCCESSFUL", "FAILED", "CANCELLED", "EXPIRED", "REFUNDED", "PARTIALLY_REFUNDED"].map(
            (s) => (
              <option key={s} value={s}>
                {t(`statuses.payment.${s}`)}
              </option>
            ),
          )}
        </Select>
        <Select
          aria-label={t("admin.method")}
          value={f.method}
          onChange={(e) => setF({ ...f, method: e.target.value })}
          className="min-w-[140px]"
        >
          <option value="">{t("admin.all")}</option>
          {["telebirr", "cbebirr", "card"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </Select>
        <Input
          type="date"
          aria-label={t("admin.from")}
          value={f.from}
          onChange={(e) => setF({ ...f, from: e.target.value })}
          className="max-w-[160px]"
        />
        <Input
          type="date"
          aria-label={t("admin.to")}
          value={f.to}
          onChange={(e) => setF({ ...f, to: e.target.value })}
          className="max-w-[160px]"
        />
        <Button type="submit" variant="secondary">
          {t("admin.search")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          loading={exportCsv.isPending}
          onClick={() => exportCsv.mutate()}
        >
          <Download className="h-4 w-4" aria-hidden />
          {exportCsv.isPending ? t("admin.exporting") : t("admin.exportCsv")}
        </Button>
      </form>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        onRetry={() => void q.refetch()}
        error={q.isError}
        page={page}
        total={q.data?.total}
        pageSize={25}
        onPage={setPage}
        emptyTitle={t("admin.emptyPayments")}
        columns={[
          {
            key: "ref",
            header: t("admin.reference"),
            render: (r) => <code className="text-xs">{r.reference}</code>,
          },
          { key: "date", header: t("admin.date"), render: (r) => fmtDate(r.createdAt) },
          { key: "client", header: t("admin.client"), render: (r) => r.clientNickname },
          {
            key: "amount",
            header: t("admin.amount"),
            render: (r) =>
              `${money(r.amount, r.currency)}${r.refundedAmount ? ` (−${r.refundedAmount})` : ""}`,
          },
          {
            key: "split",
            header: t("admin.split"),
            render: (r) =>
              r.isPackage ? (
                <span className="text-xs text-ink-muted">{t("admin.splitPackage")}</span>
              ) : r.bookingId && r.commissionAmount !== null && r.payeeAmount !== null ? (
                <span className="text-xs">
                  <span className="block">
                    {t("admin.splitCommission", {
                      percent: r.commissionPercent ?? 0,
                      amount: money(r.commissionAmount, r.currency),
                    })}
                  </span>
                  <span className="block text-ink-muted">
                    {t(r.payeeIsOrganization ? "admin.splitOrganization" : "admin.splitProfessional", {
                      amount: money(r.payeeAmount, r.currency),
                    })}
                  </span>
                </span>
              ) : (
                "—"
              ),
          },
          {
            key: "method",
            header: t("admin.method"),
            render: (r) => `${r.provider}${r.method ? ` · ${r.method}` : ""}`,
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => <StatusBadge family="payment" status={r.status} t={t} />,
          },
          {
            key: "actions",
            header: "",
            render: (r) =>
              ["SUCCESSFUL", "PARTIALLY_REFUNDED"].includes(r.status) && r.amount > r.refundedAmount ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => (
                    setRefund(r),
                    setAmount(String(r.amount - r.refundedAmount)),
                    setReason("")
                  )}
                >
                  {t("admin.refund")}
                </Button>
              ) : null,
          },
        ]}
      />
      <Dialog
        open={!!refund}
        onOpenChange={(o) => !o && setRefund(null)}
        title={t("admin.refund")}
        description={refund?.reference}
        closeLabel={t("common.close")}
      >
        <div className="space-y-3">
          <Field
            label={t("admin.refundAmount")}
            error={
              refund &&
              amount &&
              !(Number(amount) >= 1 && Number(amount) <= refund.amount - refund.refundedAmount)
                ? t("admin.refundAmountRange", { max: refund.amount - refund.refundedAmount })
                : undefined
            }
          >
            <Input
              type="number"
              min={1}
              max={refund ? refund.amount - refund.refundedAmount : undefined}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label={t("admin.auditReason")} hint={t("admin.refundReasonHint")}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button
            block
            variant="danger"
            disabled={
              !refund ||
              reason.trim().length < 3 ||
              !(Number(amount) >= 1 && Number(amount) <= refund.amount - refund.refundedAmount)
            }
            loading={doRefund.isPending}
            onClick={() => doRefund.mutate()}
          >
            {t("admin.refund")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

interface RefundRow {
  id: string;
  amount: number;
  currency: string;
  reason: string;
  status: string;
  failureReason: string | null;
  isAutomatic: boolean;
  reference: string;
  createdAt: string;
}

function Refunds() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-refunds"], queryFn: () => api.get<RefundRow[]>("/admin/refunds") });
  const retry = useMutation({
    mutationFn: (id: string) => api.post(`/admin/refunds/${id}/retry`),
    onSuccess: () => toast({ title: t("common.saved"), tone: "success" }),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["admin-refunds"] });
      void qc.invalidateQueries({ queryKey: ["admin-payments"] });
    },
  });
  return (
    <DataTable
      rows={q.data}
      loading={q.isLoading}
      error={q.isError}
      onRetry={() => void q.refetch()}
      emptyTitle={t("admin.emptyRefunds")}
      columns={[
        {
          key: "ref",
          header: t("admin.reference"),
          render: (r) => <code className="text-xs">{r.reference}</code>,
        },
        { key: "date", header: t("admin.date"), render: (r) => fmtDate(r.createdAt) },
        { key: "amount", header: t("admin.amount"), render: (r) => money(r.amount, r.currency) },
        { key: "reason", header: t("admin.reason"), render: (r) => r.reason },
        {
          key: "auto",
          header: t("admin.type"),
          render: (r) => (r.isAutomatic ? t("admin.refundAuto") : t("admin.refundManual")),
        },
        {
          key: "status",
          header: t("admin.status"),
          render: (r) => (
            <div className="space-y-1">
              <StatusBadge family="refund" status={r.status} t={t} />
              {r.status === "FAILED" && r.failureReason && (
                <p className="max-w-[260px] text-xs text-danger">{r.failureReason}</p>
              )}
            </div>
          ),
        },
        {
          key: "actions",
          header: "",
          render: (r) =>
            r.status === "FAILED" ? (
              <Button
                size="sm"
                variant="ghost"
                loading={retry.isPending && retry.variables === r.id}
                onClick={() => retry.mutate(r.id)}
              >
                {t("common.retry")}
              </Button>
            ) : null,
        },
      ]}
    />
  );
}

function Payouts() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  // Opens on the payouts that need someone (ADM-04)
  const [status, setStatus] = React.useState("REQUESTED,APPROVED");
  const q = useQuery({
    queryKey: ["admin-payouts", status],
    queryFn: () =>
      api.get<
        {
          id: string;
          amount: number;
          currency: string;
          method: string;
          accountName: string;
          accountNumberMasked: string;
          bankName: string | null;
          status: string;
          createdAt: string;
          professional: string;
          payeeKind: "PROFESSIONAL" | "ORGANIZATION";
          feeAmount: number;
          feePercent: number;
          automatic: boolean;
          failureReason: string | null;
          /** A bank from Chapa's list: can be sent through Chapa */
          fromList: boolean;
        }[]
      >("/admin/payouts", { status: status || undefined }),
  });
  // Marking as paid needs the bank transfer reference; rejecting needs a reason the professional sees (ADM-04)
  const [pending, setPending] = React.useState<{ id: string; action: "mark-paid" | "reject" } | null>(null);
  // With Chapa transfers on, approving sends the money at once
  const settings = useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => api.get<{ payouts: { transfersEnabled: boolean } }>("/admin/settings"),
  });
  const transfersOn = !!settings.data?.payouts.transfersEnabled;
  const [approving, setApproving] = React.useState<{
    id: string;
    amount: string;
    receive: string;
    fee: string;
    name: string;
    sends: boolean;
  } | null>(null);
  const [text, setText] = React.useState("");
  const act = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
      transferReference,
    }: {
      id: string;
      action: string;
      reason?: string;
      transferReference?: string;
    }) =>
      api.post<{ sent?: boolean; status?: string; failureReason?: string | null }>(
        `/admin/payouts/${id}/${action}`,
        { reason, transferReference },
      ),
    onSuccess: (r) => {
      setPending(null);
      setApproving(null);
      if (r?.sent && r.status === "FAILED")
        toast({ title: t("admin.payoutSendFailed", { reason: r.failureReason ?? "" }), tone: "error" });
      else if (r?.sent)
        toast({
          title: r.status === "PAID" ? t("admin.payoutSentPaid") : t("admin.payoutSentProcessing"),
          tone: "success",
        });
      else toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["admin-payouts"] });
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const busy = (id: string) => act.isPending && act.variables?.id === id;
  const open = (id: string, action: "mark-paid" | "reject") => (setPending({ id, action }), setText(""));
  const submit = () =>
    pending &&
    act.mutate(
      pending.action === "mark-paid"
        ? { id: pending.id, action: "mark-paid", transferReference: text.trim() }
        : { id: pending.id, action: "reject", reason: text.trim() },
    );
  return (
    <div className="space-y-3">
      <Select
        aria-label={t("admin.status")}
        value={status}
        onChange={(e) => setStatus(e.target.value)}
        className="max-w-[300px]"
      >
        <option value="REQUESTED,APPROVED">{t("admin.payoutsWaiting")}</option>
        {["REQUESTED", "APPROVED", "PROCESSING", "PAID", "FAILED", "REJECTED"].map((s) => (
          <option key={s} value={s}>
            {t(`statuses.payout.${s}`)}
          </option>
        ))}
        <option value="">{t("admin.all")}</option>
      </Select>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        emptyTitle={t("admin.emptyPayouts")}
        columns={[
          {
            key: "pro",
            header: t("admin.paidTo"),
            render: (r) => (
              <span>
                {r.professional}
                {r.payeeKind === "ORGANIZATION" && (
                  <span className="block text-xs text-ink-muted">{t("admin.payeeOrganization")}</span>
                )}
              </span>
            ),
          },
          { key: "date", header: t("admin.date"), render: (r) => fmtDate(r.createdAt) },
          {
            key: "amount",
            header: t("admin.amount"),
            render: (r) => (
              <span>
                {money(r.amount, r.currency)}
                {r.feeAmount > 0 && (
                  <span className="block text-xs text-ink-muted">
                    {t("admin.payoutFeeLine", {
                      fee: money(r.feeAmount, r.currency),
                      percent: r.feePercent,
                      receive: money(r.amount - r.feeAmount, r.currency),
                    })}
                  </span>
                )}
              </span>
            ),
          },
          {
            key: "to",
            header: t("admin.method"),
            render: (r) =>
              `${r.method}${r.bankName ? ` · ${r.bankName}` : ""} · ${r.accountName} ${r.accountNumberMasked}`,
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => (
              <span>
                <StatusBadge family="payout" status={r.status} t={t} />
                {r.automatic && (
                  <span className="block text-xs text-ink-muted">{t("admin.payoutAutomatic")}</span>
                )}
                {!r.fromList && ["REQUESTED", "APPROVED"].includes(r.status) && (
                  <span className="block text-xs text-ink-muted">{t("admin.payoutManualOnly")}</span>
                )}
                {r.status === "FAILED" && r.failureReason && (
                  <span className="block text-xs text-danger">{r.failureReason}</span>
                )}
              </span>
            ),
          },
          {
            key: "actions",
            header: t("admin.actions"),
            render: (r) => (
              <span className="flex gap-1">
                {r.status === "REQUESTED" && (
                  <Button
                    size="sm"
                    disabled={busy(r.id)}
                    onClick={() =>
                      setApproving({
                        id: r.id,
                        amount: money(r.amount, r.currency),
                        receive: money(r.amount - r.feeAmount, r.currency),
                        fee: money(r.feeAmount, r.currency),
                        name: r.professional,
                        sends: transfersOn && r.fromList,
                      })
                    }
                  >
                    {transfersOn && r.fromList ? t("admin.approveAndSend") : t("admin.approve")}
                  </Button>
                )}
                {r.status === "APPROVED" && (
                  <Button size="sm" disabled={busy(r.id)} onClick={() => open(r.id, "mark-paid")}>
                    {t("admin.markPaid")}
                  </Button>
                )}
                {["REQUESTED", "APPROVED"].includes(r.status) && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy(r.id)}
                    onClick={() => open(r.id, "reject")}
                  >
                    {t("admin.reject")}
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
      <Dialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.action === "mark-paid" ? t("admin.markPaid") : t("admin.reject")}
        closeLabel={t("common.close")}
      >
        <div className="space-y-3">
          {pending?.action === "mark-paid" ? (
            <Field label={t("admin.transferReference")}>
              <Input value={text} maxLength={100} onChange={(e) => setText(e.target.value)} />
            </Field>
          ) : (
            <Field label={t("admin.payoutRejectReason")}>
              <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          )}
          <Button
            block
            variant={pending?.action === "reject" ? "danger" : undefined}
            disabled={text.trim().length < 3}
            loading={act.isPending}
            onClick={submit}
          >
            {pending?.action === "mark-paid" ? t("admin.markPaid") : t("admin.reject")}
          </Button>
        </div>
      </Dialog>
      <ConfirmDialog
        open={!!approving}
        onOpenChange={(o) => !o && setApproving(null)}
        title={approving?.sends ? t("admin.approveAndSendTitle") : t("admin.approvePayoutTitle")}
        description={
          approving?.sends
            ? t("admin.approveAndSendBody", {
                receive: approving.receive,
                fee: approving.fee,
                name: approving.name,
              })
            : t("admin.approvePayoutBody", { amount: approving?.amount, name: approving?.name })
        }
        confirmLabel={approving?.sends ? t("admin.approveAndSend") : t("admin.approve")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        loading={act.isPending}
        onConfirm={() => approving && act.mutate({ id: approving.id, action: "approve" })}
      />
    </div>
  );
}

// ---------- Bookings ----------
export function BookingsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = React.useState("");
  const [page, setPage] = React.useState(1);
  const q = useQuery({
    queryKey: ["admin-bookings", status, page],
    queryFn: () =>
      api.get<
        Paged<{
          id: string;
          startsAt: string;
          status: string;
          sessionType: string;
          price: number;
          currency: string;
          kind: string;
          client: string;
          professional: string;
        }>
      >("/admin/bookings", { status: status || undefined, page, pageSize: 25 }),
  });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("admin.bookings")}</h1>
      <Select
        aria-label={t("admin.status")}
        value={status}
        onChange={(e) => (setStatus(e.target.value), setPage(1))}
        className="max-w-[220px]"
      >
        <option value="">{t("admin.all")}</option>
        {["HELD", "PENDING_ACCEPT", "CONFIRMED", "COMPLETED", "CANCELLED", "NO_SHOW", "REFUNDED"].map((s) => (
          <option key={s} value={s}>
            {t(`statuses.booking.${s}`)}
          </option>
        ))}
      </Select>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        page={page}
        total={q.data?.total}
        pageSize={25}
        onPage={setPage}
        emptyTitle={t("admin.emptyBookings")}
        columns={[
          { key: "when", header: t("admin.date"), render: (r) => fmtDate(r.startsAt) },
          { key: "pro", header: t("admin.professional"), render: (r) => r.professional },
          { key: "client", header: t("admin.client"), render: (r) => r.client },
          {
            key: "type",
            header: t("admin.type"),
            render: (r) =>
              `${t(`sessionTypes.${r.sessionType}`)}${r.kind !== "STANDARD" ? ` · ${t(`admin.kinds.${r.kind}`, { defaultValue: r.kind })}` : ""}`,
          },
          {
            key: "price",
            header: t("admin.amount"),
            render: (r) => (r.price ? money(r.price, r.currency) : t("common.free")),
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => <StatusBadge family="booking" status={r.status} t={t} />,
          },
        ]}
      />
    </div>
  );
}

// ---------- Clients (nickname only) ----------
export function ClientsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = React.useState("");
  const [q2, setQ2] = React.useState("");
  const [page, setPage] = React.useState(1);
  const q = useQuery({
    queryKey: ["admin-clients", q2, page],
    queryFn: () =>
      api.get<
        Paged<{
          id: string;
          nickname: string;
          isAnonymous: boolean;
          city: string | null;
          country: string;
          createdAt: string;
          bookings: number;
          active: boolean;
        }>
      >("/admin/clients", { q: q2 || undefined, page, pageSize: 25 }),
  });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("admin.clients")}</h1>
      <Alert tone="info">{t("admin.nicknameOnly")}</Alert>
      <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), setPage(1), setQ2(search))}>
        <Input
          className="max-w-xs"
          placeholder={t("admin.search")}
          aria-label={t("admin.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button type="submit" variant="secondary">
          {t("admin.search")}
        </Button>
      </form>
      <DataTable
        rows={q.data?.items}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        page={page}
        total={q.data?.total}
        pageSize={25}
        onPage={setPage}
        emptyTitle={t("admin.emptyClients")}
        columns={[
          {
            key: "nick",
            header: t("auth.nickname"),
            render: (r) => <span className="font-medium text-navy">{r.nickname}</span>,
          },
          {
            key: "anon",
            header: t("auth.anonymous"),
            render: (r) => (r.isAnonymous ? t("common.yes") : t("common.no")),
          },
          {
            key: "where",
            header: t("account.city"),
            render: (r) => [r.city, r.country].filter(Boolean).join(", "),
          },
          { key: "bookings", header: t("admin.bookings"), render: (r) => r.bookings },
          { key: "since", header: t("admin.date"), render: (r) => fmtDate(r.createdAt) },
          {
            key: "active",
            header: t("admin.status"),
            render: (r) => (
              <Badge tone={r.active ? "success" : "neutral"}>
                {r.active ? t("admin.clientActive") : t("admin.clientDeleted")}
              </Badge>
            ),
          },
        ]}
      />
    </div>
  );
}

// ---------- Reviews moderation ----------
export function ReviewsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [status, setStatus] = React.useState("PENDING");
  const q = useQuery({
    queryKey: ["admin-reviews", status],
    queryFn: () =>
      api.get<
        {
          id: string;
          rating: number;
          text: string | null;
          tags: string[];
          status: string;
          createdAt: string;
          professional: string;
          /** Organization sessions are rated for the organization (stage O6) */
          organization: string | null;
          client: string;
          isAnonymous: boolean;
          reports: number;
          reportReasons: string[];
          reply: string | null;
        }[]
      >("/admin/reviews", { status }),
  });
  const toast = useToast();
  // Publishing or hiding a review asks first; hiding needs a reason for the audit log (SAF-11)
  const [deciding, setDeciding] = React.useState<{
    id: string;
    action: "approve" | "reject";
    name: string;
  } | null>(null);
  const act = useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: "approve" | "reject"; reason?: string }) =>
      api.post(`/admin/reviews/${id}/${action}`, { reason: action === "reject" ? reason : undefined }),
    onSuccess: () => {
      setDeciding(null);
      toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["admin-reviews"] });
    },
  });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("admin.reviews")}</h1>
      <div className="flex gap-2">
        {["PENDING", "REPORTED", "APPROVED", "REJECTED"].map((s) => (
          <Button
            key={s}
            size="sm"
            variant={status === s ? "primary" : "secondary"}
            onClick={() => setStatus(s)}
          >
            {s === "REPORTED" ? t("admin.reported") : t(`statuses.review.${s}`)}
          </Button>
        ))}
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        columns={[
          {
            key: "pro",
            header: t("admin.reviewFor"),
            render: (r) =>
              r.organization ? (
                <span>
                  {r.organization}
                  <span className="block text-xs text-ink-muted">
                    {t("admin.reviewOrgMember", { name: r.professional })}
                  </span>
                </span>
              ) : (
                r.professional
              ),
          },
          {
            key: "rating",
            header: t("review.rating"),
            render: (r) => (
              <span className="inline-flex items-center gap-1">
                <Star className="h-4 w-4 fill-rating text-rating" aria-hidden />
                {r.rating}
              </span>
            ),
          },
          {
            key: "text",
            header: t("review.text"),
            // The full text: a moderator decides on what was written, not on three lines of it (ADM-15)
            render: (r) => (
              <span className="block max-w-md whitespace-pre-wrap">
                {r.text ?? "—"}
                {r.tags.length ? (
                  <span className="block text-xs text-ink-muted">
                    {r.tags.map((x) => t(`review.tagNames.${x}`)).join(", ")}
                  </span>
                ) : null}
                {r.reportReasons?.length ? (
                  <span className="mt-1 block text-xs text-danger">
                    {t("admin.reportReasons")}: {r.reportReasons.join(" · ")}
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            key: "client",
            header: t("admin.client"),
            render: (r) => (r.isAnonymous ? `${r.client} (${t("admin.anonymousShort")})` : r.client),
          },
          { key: "reports", header: t("admin.reports"), render: (r) => r.reports || "—" },
          {
            key: "actions",
            header: t("admin.actions"),
            render: (r) => (
              <span className="flex gap-1">
                {r.status !== "APPROVED" && (
                  <Button
                    size="sm"
                    onClick={() =>
                      setDeciding({ id: r.id, action: "approve", name: r.organization ?? r.professional })
                    }
                  >
                    {t("admin.approve")}
                  </Button>
                )}
                {r.status !== "REJECTED" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setDeciding({ id: r.id, action: "reject", name: r.organization ?? r.professional })
                    }
                  >
                    {t("admin.reject")}
                  </Button>
                )}
              </span>
            ),
          },
        ]}
        emptyTitle={t("admin.emptyReviews")}
      />
      <ConfirmDialog
        open={!!deciding}
        onOpenChange={(o) => {
          if (!o) {
            setDeciding(null);
            act.reset();
          }
        }}
        title={deciding?.action === "approve" ? t("admin.reviewApproveTitle") : t("admin.reviewRejectTitle")}
        description={
          deciding?.action === "approve"
            ? t("admin.reviewApproveBody", { name: deciding.name })
            : t("admin.reviewRejectBody", { name: deciding?.name ?? "" })
        }
        confirmLabel={deciding?.action === "approve" ? t("admin.approve") : t("admin.reject")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone={deciding?.action === "reject" ? "danger" : "default"}
        reason={
          deciding?.action === "reject"
            ? { label: t("admin.auditReason"), required: true, minLength: 3, maxLength: 1000 }
            : undefined
        }
        loading={act.isPending}
        error={act.isError ? errMsg(act.error) : null}
        onConfirm={(reason) => deciding && act.mutate({ ...deciding, reason })}
      />
    </div>
  );
}
