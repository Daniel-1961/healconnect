// Organizations, stage O6: the organization's earnings and payouts (owner only), and its reviews with one
// public reply each (owner and managers). Members are paid by the organization, outside HealConnect.
import {
  type OrgEarningsDto,
  type OrgLedgerLineDto,
  type OrgReviewDto,
  TIMEZONE_ADDIS,
} from "@healconnect/shared";
import { Alert, Badge, Button, EmptyState, Field, Skeleton, Textarea, useToast } from "@healconnect/ui";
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
import {
  AccountDialog,
  AccountSummary,
  PayoutDialog,
  PayoutHistory,
  SplitNote,
  WithdrawSummary,
} from "../payouts/PayoutParts";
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
  const qc = useQueryClient();
  const [payoutOpen, setPayoutOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  if (area.role !== "OWNER") return <Navigate to="/org" replace />;
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.isError && !q.data) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  const first = q.data!.pages[0]!;
  const ledger = q.data!.pages.flatMap((p) => p.ledger);
  const account = first.payoutAccount;
  const canRequest = !!account && first.withdraw.available >= first.minPayoutEtb;
  const refresh = () => void qc.invalidateQueries({ queryKey: EARNINGS_KEY });

  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgMoney.title")} description={t("orgMoney.subtitle")} />

      <div className="flex flex-col justify-between gap-4 border border-white/10 bg-[#243E54] p-6 text-white shadow-soft dark:bg-[#162330] sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-white/75">{t("pro.balance")}</p>
          <p className="mt-1.5 text-3xl font-bold tabular-nums text-white">
            {fmt.money(first.balanceEtb, "ETB")}
          </p>
          <WithdrawSummary w={first.withdraw} terms={first.terms} />
          {first.withdraw.available < first.minPayoutEtb && (
            <p className="mt-1 text-sm text-white/75">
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
                {account ? t("orgMoney.changeAccount") : t("orgMoney.addAccount")}
              </Button>
            }
          >
            {account ? (
              <AccountSummary account={account} />
            ) : (
              <p className="text-sm text-ink-muted">{t("orgMoney.noAccount")}</p>
            )}
            <p className="mt-3 text-xs text-ink-muted">
              {first.terms.feePercent > 0
                ? t("payouts.feeIntro", { percent: first.terms.feePercent })
                : t("payouts.noFee")}
            </p>
          </ProPanel>

          <ProPanel title={t("pro.payoutHistory")} icon={Wallet}>
            <PayoutHistory payouts={first.payouts} />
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

      {account && (
        <PayoutDialog
          open={payoutOpen}
          onOpenChange={setPayoutOpen}
          path="/org/payouts"
          available={first.withdraw.available}
          minPayoutEtb={first.minPayoutEtb}
          terms={first.terms}
          account={account}
          onDone={refresh}
        />
      )}
      <AccountDialog
        open={accountOpen}
        onOpenChange={setAccountOpen}
        path="/org/payout-account"
        onSaved={refresh}
        nameHint={t("orgMoney.accountHint")}
      />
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
        <SplitNote split={e.split} currency={e.currency} />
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
