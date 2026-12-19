// Organizations, stage O6: the organization's earnings and payouts (owner only), and its reviews with one
// public reply each (owner and managers). Members are paid by the organization, outside HealConnect.
import {
  type OrgEarningsDto,
  type OrgLedgerLineDto,
  type OrgReviewDto,
  PAYOUT_METHODS,
  TIMEZONE_ADDIS,
  normalizePhone,
  phoneSchema,
} from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  PhoneInput,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Landmark, MessageSquareQuote, Receipt, Star, Wallet } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { ProHeaderBar, ProPanel } from "../pro/ProLayout";
import { useOrgContext } from "./OrgLayout";

const EARNINGS_KEY = ["org-earnings"];
const REVIEWS_KEY = ["org-reviews"];

// ---------- Earnings ----------

export function OrgEarningsPage() {
  const { t } = useTranslation();
  useSeo(t("orgMoney.title"));
  const area = useOrgContext();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const q = useInfiniteQuery({
    queryKey: EARNINGS_KEY,
    queryFn: ({ pageParam }) => api.get<OrgEarningsDto>("/org/earnings", { page: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.hasMore ? all.length : undefined),
    enabled: area.role === "OWNER",
  });
  const [payoutOpen, setPayoutOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  if (area.role !== "OWNER") return <Navigate to="/org" replace />;
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.isError && !q.data) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  const first = q.data!.pages[0]!;
  const ledger = q.data!.pages.flatMap((p) => p.ledger);
  const canRequest = first.balanceEtb >= first.minPayoutEtb && first.payoutAccount !== null;
  const methodLabel = (m: string) => (m === "BANK" ? t("pro.bank") : "telebirr");

  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgMoney.title")} description={t("orgMoney.subtitle")} />

      <div className="flex flex-col justify-between gap-4 border border-white/10 bg-[#243E54] p-6 text-white shadow-soft dark:bg-[#162330] sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-white/75">{t("pro.balance")}</p>
          <p className="mt-1.5 text-3xl font-bold tabular-nums text-white">
            {fmt.money(first.balanceEtb, "ETB")}
          </p>
          {first.balanceEtb < first.minPayoutEtb && (
            <p className="mt-2 text-sm text-white/75">
              {t("pro.minPayout", { amount: fmt.money(first.minPayoutEtb, "ETB") })}
            </p>
          )}
        </div>
        <Button size="lg" className="rounded-full" disabled={!canRequest} onClick={() => setPayoutOpen(true)}>
          <Wallet className="h-5 w-5" aria-hidden />
          {t("pro.requestPayout")}
        </Button>
      </div>

      <Alert tone="info">{t("orgMoney.membersNote")}</Alert>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_1.35fr]">
        <div className="space-y-6">
          <ProPanel
            title={t("orgMoney.account")}
            icon={Landmark}
            action={
              <Button
                size="sm"
                variant="secondary"
                className="rounded-full"
                onClick={() => setAccountOpen(true)}
              >
                {first.payoutAccount ? t("orgMoney.changeAccount") : t("orgMoney.addAccount")}
              </Button>
            }
          >
            {first.payoutAccount ? (
              <p className="text-sm text-ink">
                <span className="font-semibold text-navy">{first.payoutAccount.accountName}</span>
                <span className="block text-ink-muted">
                  {first.payoutAccount.method === "BANK" && first.payoutAccount.bankName
                    ? first.payoutAccount.bankName
                    : methodLabel(first.payoutAccount.method)}{" "}
                  {first.payoutAccount.accountNumberMasked}
                </span>
              </p>
            ) : (
              <p className="text-sm text-ink-muted">{t("orgMoney.noAccount")}</p>
            )}
          </ProPanel>

          <ProPanel title={t("pro.payoutHistory")} icon={Wallet}>
            {first.payouts.length === 0 ? (
              <p className="text-sm text-ink-muted">{t("pro.payoutsEmpty")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {first.payouts.map((p) => (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <span className="min-w-0">
                      <span className="font-semibold text-navy">{fmt.money(p.amount, p.currency)}</span> ·{" "}
                      <span className="text-sm text-ink">
                        {methodLabel(p.method)} {p.accountNumberMasked}
                      </span>
                      <span className="block text-xs text-ink-muted">
                        {p.status === "PAID" && p.paidAt
                          ? t("pro.paidOn", { date: fmt.date(p.paidAt) })
                          : fmt.date(p.createdAt)}
                      </span>
                      {p.status === "REJECTED" && p.rejectReason && (
                        <span className="mt-0.5 block text-xs text-danger">
                          {t("pro.payoutRejected", { reason: p.rejectReason })}
                        </span>
                      )}
                    </span>
                    <StatusBadge family="payout" status={p.status} t={t} />
                  </li>
                ))}
              </ul>
            )}
          </ProPanel>
        </div>

        <ProPanel title={t("pro.ledgerTitle")} icon={Receipt}>
          {ledger.length === 0 ? (
            <div>
              <p className="font-medium text-navy">{t("pro.ledgerEmpty")}</p>
              <p className="mt-1 text-sm text-ink-muted">{t("orgMoney.ledgerEmptyBody")}</p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-line">
                {ledger.map((e) => (
                  <LedgerLine key={e.id} e={e} />
                ))}
              </ul>
              {q.hasNextPage && (
                <Button
                  variant="secondary"
                  className="mt-4 rounded-full"
                  loading={q.isFetchingNextPage}
                  onClick={() => void q.fetchNextPage()}
                >
                  {t("find.loadMore")}
                </Button>
              )}
            </>
          )}
        </ProPanel>
      </div>

      <PayoutDialog open={payoutOpen} onOpenChange={setPayoutOpen} earnings={first} />
      <AccountDialog open={accountOpen} onOpenChange={setAccountOpen} />
    </div>
  );
}

function LedgerLine({ e }: { e: OrgLedgerLineDto }) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const kind =
    e.type === "SESSION_EARNING" && e.description === "Missed session"
      ? t("orgMoney.ledger.MISSED")
      : t(`orgMoney.ledger.${e.type}`, { defaultValue: e.description ?? e.type });
  return (
    <li className="flex justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
      <span className="min-w-0">
        <span className="text-ink">{kind}</span>
        {e.session && (
          <span className="block text-xs text-ink-muted">
            {t("orgMoney.sessionLine", {
              type: t(`sessionTypes.${e.session.sessionType}`),
              date: fmt.dateTime(e.session.startsAt),
              name: e.session.memberName,
            })}
          </span>
        )}
        <span className="block text-xs text-ink-muted">{fmt.date(e.createdAt)}</span>
      </span>
      <span
        className={`shrink-0 font-semibold tabular-nums ${e.amount < 0 ? "text-danger" : "text-success"}`}
      >
        {fmt.money(e.amount, e.currency, { signed: true })}
      </span>
    </li>
  );
}

function PayoutDialog({
  open,
  onOpenChange,
  earnings,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  earnings: OrgEarningsDto;
}) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const toast = useToast();
  const qc = useQueryClient();
  const [amount, setAmount] = React.useState("");
  const [error, setError] = React.useState<string>();
  const send = useMutation({
    mutationFn: (amountEtb: number) => api.post("/org/payouts", { amountEtb }),
    onSuccess: () => {
      onOpenChange(false);
      setAmount("");
      void qc.invalidateQueries({ queryKey: EARNINGS_KEY });
      toast({ title: t("pro.payoutSent"), tone: "success" });
    },
  });
  const min = earnings.minPayoutEtb;
  const max = earnings.balanceEtb;
  const range = { min: fmt.money(min, "ETB"), max: fmt.money(max, "ETB") };
  const acc = earnings.payoutAccount;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!send.isPending) {
          send.reset();
          setError(undefined);
          onOpenChange(o);
        }
      }}
      title={t("pro.requestPayout")}
      closeLabel={t("common.close")}
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const n = Number(amount);
          if (!Number.isInteger(n) || n < min || n > max) return setError(t("pro.amountRange", range));
          setError(undefined);
          send.mutate(n);
        }}
      >
        {acc && (
          <p className="text-sm text-ink">
            {t("orgMoney.paidTo", {
              name: acc.accountName,
              account: `${acc.method === "BANK" ? (acc.bankName ?? t("pro.bank")) : "telebirr"} ${acc.accountNumberMasked}`,
            })}
          </p>
        )}
        <Field label={t("pro.amountToWithdraw")} hint={t("pro.amountRangeHint", range)} error={error}>
          <Input
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        {send.isError && <Alert tone="danger">{apiErrorMessage(t, send.error)}</Alert>}
        <Button type="submit" block loading={send.isPending}>
          {t("common.submit")}
        </Button>
      </form>
    </Dialog>
  );
}

const blankAccount = { method: "BANK", accountName: "", accountNumber: "", bankName: "" };

function AccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = React.useState(blankAccount);
  const [errors, setErrors] = React.useState<Partial<Record<keyof typeof blankAccount, string>>>({});
  const save = useMutation({
    mutationFn: (body: unknown) => api.put("/org/payout-account", body),
    onSuccess: () => {
      onOpenChange(false);
      setF(blankAccount);
      void qc.invalidateQueries({ queryKey: EARNINGS_KEY });
      toast({ title: t("common.saved"), tone: "success" });
    },
  });
  const submit = () => {
    const e: typeof errors = {};
    if (f.accountName.trim().length < 2) e.accountName = t("validation.minChars", { min: 2 });
    if (
      f.method === "TELEBIRR"
        ? !phoneSchema.safeParse(f.accountNumber).success
        : f.accountNumber.trim().length < 4
    )
      e.accountNumber =
        f.method === "TELEBIRR" ? t("validation.phone") : t("validation.minChars", { min: 4 });
    if (f.method === "BANK" && f.bankName.trim().length < 2) e.bankName = t("validation.required");
    setErrors(e);
    if (Object.keys(e).length) return;
    save.mutate({
      method: f.method,
      accountName: f.accountName.trim(),
      accountNumber: f.method === "TELEBIRR" ? normalizePhone(f.accountNumber) : f.accountNumber.trim(),
      bankName: f.method === "BANK" ? f.bankName.trim() : undefined,
    });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!save.isPending) {
          save.reset();
          setErrors({});
          onOpenChange(o);
        }
      }}
      title={t("orgMoney.account")}
      closeLabel={t("common.close")}
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className="text-sm text-ink-muted">{t("orgMoney.accountHint")}</p>
        <Field label={t("pro.payoutMethod")}>
          <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {PAYOUT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m === "BANK" ? t("pro.bank") : "telebirr"}
              </option>
            ))}
          </Select>
        </Field>
        {f.method === "BANK" && (
          <Field label={t("pro.bank")} error={errors.bankName}>
            <Input
              value={f.bankName}
              maxLength={80}
              onChange={(e) => setF({ ...f, bankName: e.target.value })}
            />
          </Field>
        )}
        <Field label={t("orgMoney.accountName")} error={errors.accountName}>
          <Input
            value={f.accountName}
            maxLength={100}
            onChange={(e) => setF({ ...f, accountName: e.target.value })}
          />
        </Field>
        <Field
          label={f.method === "BANK" ? t("pro.accountNumber") : t("pro.telebirrNumber")}
          error={errors.accountNumber}
        >
          {f.method === "BANK" ? (
            <Input
              value={f.accountNumber}
              inputMode="numeric"
              maxLength={40}
              onChange={(e) => setF({ ...f, accountNumber: e.target.value })}
            />
          ) : (
            <PhoneInput value={f.accountNumber} onValueChange={(v) => setF({ ...f, accountNumber: v })} />
          )}
        </Field>
        {save.isError && <Alert tone="danger">{apiErrorMessage(t, save.error)}</Alert>}
        <Button type="submit" block loading={save.isPending}>
          {t("common.save")}
        </Button>
      </form>
    </Dialog>
  );
}

// ---------- Reviews ----------

export function OrgReviewsPage() {
  const { t } = useTranslation();
  useSeo(t("orgMoney.reviewsTitle"));
  const q = useQuery({ queryKey: REVIEWS_KEY, queryFn: () => api.get<OrgReviewDto[]>("/org/reviews") });
  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgMoney.reviewsTitle")} description={t("orgMoney.reviewsSubtitle")} />
      {q.isLoading ? (
        <Skeleton className="h-48" />
      ) : q.isError || !q.data ? (
        <LoadError onRetry={q.refetch} />
      ) : q.data.length === 0 ? (
        <EmptyState icon={Star} title={t("orgMoney.noReviews")} description={t("orgMoney.noReviewsBody")} />
      ) : (
        <ProPanel title={t("orgMoney.reviewsTitle")} icon={MessageSquareQuote} bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {q.data.map((r) => (
              <ReviewItem key={r.id} r={r} />
            ))}
          </ul>
        </ProPanel>
      )}
    </div>
  );
}

function ReviewItem({ r }: { r: OrgReviewDto }) {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [reply, setReply] = React.useState("");
  const send = useMutation({
    mutationFn: () => api.post(`/org/reviews/${r.id}/reply`, { reply: reply.trim() }),
    onSuccess: () => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: REVIEWS_KEY });
      toast({ title: t("orgMoney.replySent"), tone: "success" });
    },
  });
  return (
    <li className="space-y-2 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span className="font-semibold text-navy" aria-label={t("review.star", { count: r.rating })}>
            {"★".repeat(r.rating)}
            <span className="text-line">{"★".repeat(5 - r.rating)}</span>
          </span>
          <span className="text-xs text-ink-muted">{fmt.date(r.createdAt)}</span>
        </span>
        {r.status === "PENDING" && <Badge tone="warning">{t("orgMoney.pending")}</Badge>}
      </div>
      {r.text && <p className="text-sm text-ink">{r.text}</p>}
      {r.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {r.tags.map((tag) => (
            <Badge key={tag} tone="teal">
              {t(`review.tagNames.${tag}`, { defaultValue: tag })}
            </Badge>
          ))}
        </div>
      )}
      {r.reply ? (
        <div className="border-l-2 border-teal pl-3 text-sm">
          <p className="text-xs font-semibold text-ink-muted">{t("orgMoney.yourReply")}</p>
          <p className="text-ink">{r.reply}</p>
        </div>
      ) : r.status !== "PENDING" && !open ? (
        <Button size="sm" variant="secondary" className="rounded-full" onClick={() => setOpen(true)}>
          {t("orgMoney.reply")}
        </Button>
      ) : open ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (reply.trim().length >= 2) send.mutate();
          }}
        >
          <Field label={t("orgMoney.reply")} hint={t("orgMoney.replyHint")}>
            <Textarea value={reply} maxLength={500} rows={3} onChange={(e) => setReply(e.target.value)} />
          </Field>
          {send.isError && <Alert tone="danger">{apiErrorMessage(t, send.error)}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={send.isPending} disabled={reply.trim().length < 2}>
              {t("orgMoney.sendReply")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
