// Payments (transactions, refunds, payouts), bookings, clients, reviews moderation.
import {
  Alert,
  Badge,
  Button,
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
import { API_URL, api, tokenStore } from "../lib/api";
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
  const exportCsv = async () => {
    const qs = new URLSearchParams(query as Record<string, string>).toString();
    const res = await fetch(`${API_URL}/admin/payments/export.csv?${qs}`, {
      headers: { Authorization: `Bearer ${tokenStore.get()}` },
    });
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `healconnect-revenue-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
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
              <option key={s}>{s}</option>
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
        <Button type="button" variant="ghost" onClick={exportCsv}>
          <Download className="h-4 w-4" aria-hidden />
          {t("admin.exportCsv")}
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
          <Field label={t("admin.refundAmount")}>
            <Input
              type="number"
              min={1}
              max={refund ? refund.amount - refund.refundedAmount : undefined}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label={t("admin.reason")}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Button
            block
            variant="danger"
            disabled={reason.trim().length < 3 || !Number(amount)}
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
      columns={[
        {
          key: "ref",
          header: t("admin.reference"),
          render: (r) => <code className="text-xs">{r.reference}</code>,
        },
        { key: "date", header: t("admin.date"), render: (r) => fmtDate(r.createdAt) },
        { key: "amount", header: t("admin.amount"), render: (r) => money(r.amount, r.currency) },
        { key: "reason", header: t("admin.reason"), render: (r) => r.reason },
        { key: "auto", header: t("admin.type"), render: (r) => (r.isAutomatic ? "auto" : "manual") },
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
  const q = useQuery({
    queryKey: ["admin-payouts"],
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
        }[]
      >("/admin/payouts"),
  });
  // Marking as paid needs the bank transfer reference; rejecting needs a reason the professional sees (ADM-04)
  const [pending, setPending] = React.useState<{ id: string; action: "mark-paid" | "reject" } | null>(null);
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
    }) => api.post(`/admin/payouts/${id}/${action}`, { reason, transferReference }),
    onSuccess: () => {
      setPending(null);
      void qc.invalidateQueries({ queryKey: ["admin-payouts"] });
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const open = (id: string, action: "mark-paid" | "reject") => (setPending({ id, action }), setText(""));
  const submit = () =>
    pending &&
    act.mutate(
      pending.action === "mark-paid"
        ? { id: pending.id, action: "mark-paid", transferReference: text.trim() }
        : { id: pending.id, action: "reject", reason: text.trim() },
    );
  return (
    <>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        columns={[
          { key: "pro", header: t("admin.professional"), render: (r) => r.professional },
          { key: "date", header: t("admin.date"), render: (r) => fmtDate(r.createdAt) },
          { key: "amount", header: t("admin.amount"), render: (r) => money(r.amount, r.currency) },
          {
            key: "to",
            header: t("admin.method"),
            render: (r) =>
              `${r.method}${r.bankName ? ` · ${r.bankName}` : ""} · ${r.accountName} ${r.accountNumberMasked}`,
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => <StatusBadge family="payout" status={r.status} t={t} />,
          },
          {
            key: "actions",
            header: t("admin.actions"),
            render: (r) => (
              <span className="flex gap-1">
                {r.status === "REQUESTED" && (
                  <Button size="sm" onClick={() => act.mutate({ id: r.id, action: "approve" })}>
                    {t("admin.approve")}
                  </Button>
                )}
                {r.status === "APPROVED" && (
                  <Button size="sm" onClick={() => open(r.id, "mark-paid")}>
                    {t("admin.markPaid")}
                  </Button>
                )}
                {["REQUESTED", "APPROVED"].includes(r.status) && (
                  <Button size="sm" variant="ghost" onClick={() => open(r.id, "reject")}>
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
    </>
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
          <option key={s}>{s}</option>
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
        columns={[
          { key: "when", header: t("admin.date"), render: (r) => fmtDate(r.startsAt) },
          { key: "pro", header: t("admin.professional"), render: (r) => r.professional },
          { key: "client", header: t("admin.client"), render: (r) => r.client },
          {
            key: "type",
            header: t("admin.type"),
            render: (r) =>
              `${t(`sessionTypes.${r.sessionType}`)}${r.kind !== "STANDARD" ? ` · ${r.kind}` : ""}`,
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
              <Badge tone={r.active ? "success" : "neutral"}>{r.active ? "active" : "deleted"}</Badge>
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
          client: string;
          isAnonymous: boolean;
          reports: number;
          reply: string | null;
        }[]
      >("/admin/reviews", { status }),
  });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "reject" }) =>
      api.post(`/admin/reviews/${id}/${action}`, {
        reason: action === "reject" ? "Does not follow review guidelines" : undefined,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-reviews"] }),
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
            {s === "REPORTED" ? t("admin.reported") : s}
          </Button>
        ))}
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        columns={[
          { key: "pro", header: t("admin.professional"), render: (r) => r.professional },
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
            render: (r) => (
              <span className="line-clamp-3 max-w-md">
                {r.text ?? "—"}
                {r.tags.length ? (
                  <span className="block text-xs text-ink-muted">
                    {r.tags.map((x) => t(`review.tagNames.${x}`)).join(", ")}
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            key: "client",
            header: t("admin.client"),
            render: (r) => (r.isAnonymous ? `${r.client} (anon)` : r.client),
          },
          { key: "reports", header: t("admin.reports"), render: (r) => r.reports || "—" },
          {
            key: "actions",
            header: t("admin.actions"),
            render: (r) => (
              <span className="flex gap-1">
                {r.status !== "APPROVED" && (
                  <Button size="sm" onClick={() => act.mutate({ id: r.id, action: "approve" })}>
                    {t("admin.approve")}
                  </Button>
                )}
                {r.status !== "REJECTED" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => act.mutate({ id: r.id, action: "reject" })}
                  >
                    {t("admin.reject")}
                  </Button>
                )}
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}
