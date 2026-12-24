// Professional bookings list (accept/decline, move, cancel, missed, start session) and earnings + payouts
// (Prompts 7, 8, PRO-06). Times are Addis Ababa time with the Ethiopian clock under them.
import {
  type BookingDto,
  type LedgerSplitDto,
  type PayoutAccountDto,
  type PayoutDto,
  type PayoutTermsDto,
  type ProOrgSessionDto,
  type WithdrawDto,
  TIMEZONE_ADDIS,
  joinWindow,
} from "@healconnect/shared";
import {
  Badge,
  Button,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@healconnect/ui";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarCheck, Landmark, Receipt, Wallet } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { LoadError, Query } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";
import { useNow } from "../../lib/useNow";
import { RescheduleDialog } from "../booking/RescheduleDialog";
import {
  AccountDialog,
  AccountSummary,
  PayoutDialog,
  PayoutHistory,
  SplitNote,
  WithdrawSummary,
} from "../payouts/PayoutParts";
import { PhoneSessionPanel, inPhoneWindow } from "../session/PhoneSessionPanel";
import { ProHeaderBar, ProPanel } from "./ProLayout";
import { canMarkMissed, useProBookingActions } from "./useProBookingActions";

/** "10:00 AM · Name" with the Ethiopian clock, the date in both calendars and the session details. */
export function ProBookingWhen({
  startsAt,
  clientName,
  sessionType,
  durationMinutes,
}: {
  startsAt: string;
  clientName: string;
  sessionType: string;
  durationMinutes: number;
}) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const eth = f.ethClock(startsAt);
  return (
    <div className="min-w-0">
      <p className="font-semibold text-navy">
        <span className="whitespace-nowrap">{f.time(startsAt)}</span> · {clientName}
      </p>
      {eth && <p className="text-sm text-ink-muted">{t("common.ethiopianTimeValue", { time: eth })}</p>}
      <p className="text-sm text-ink-muted">
        {f.day(startsAt)} ({f.ethDate(startsAt)}) · {t(`sessionTypes.${sessionType}`)} ·{" "}
        {t("common.minutes", { count: durationMinutes })}
      </p>
    </div>
  );
}

export function ProBookingsPage() {
  const { t } = useTranslation();
  useSeo(t("pro.bookings"));
  const [params, setParams] = useSearchParams();
  const tab = (["pending", "upcoming", "past"] as const).find((x) => x === params.get("tab")) ?? "upcoming";
  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("pro.bookings")} description={t("common.addisTime")} />
      <Tabs value={tab} onValueChange={(v) => setParams({ tab: v }, { replace: true })}>
        <TabsList className="flex-wrap rounded-sm border border-line bg-surface p-1 shadow-soft">
          <TabsTrigger value="pending" className="rounded-sm">
            {t("pro.requests")}
          </TabsTrigger>
          <TabsTrigger value="upcoming" className="rounded-sm">
            {t("bookings.upcoming")}
          </TabsTrigger>
          <TabsTrigger value="past" className="rounded-sm">
            {t("bookings.past")}
          </TabsTrigger>
        </TabsList>
        {(["pending", "upcoming", "past"] as const).map((s) => (
          <TabsContent key={s} value={s} className="mt-4">
            <ProBookingList scope={s} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}

const EMPTY = {
  pending: ["pro.emptyPending", "pro.emptyPendingBody"],
  upcoming: ["bookings.emptyUpcoming", "pro.emptyUpcomingBody"],
  past: ["bookings.emptyPast", undefined],
} as const;

function ProBookingList({ scope }: { scope: "pending" | "upcoming" | "past" }) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  // New requests and changed statuses show up without a reload (PRO-18)
  const q = useQuery({
    queryKey: ["pro-bookings", scope],
    queryFn: () => api.get<BookingDto[]>("/pro/bookings", { scope }),
    refetchInterval: 60_000,
  });
  const actions = useProBookingActions();
  const [moving, setMoving] = React.useState<BookingDto | null>(null);
  const [title, body] = EMPTY[scope];
  return (
    <Query
      q={q}
      isEmpty={(rows) => rows.length === 0}
      empty={{ icon: CalendarCheck, title: t(title), description: body ? t(body) : undefined }}
    >
      {(rows) => (
        <div className="border border-line bg-surface shadow-soft">
          <ul className="divide-y divide-line">
            {rows.map((b) => (
              <li
                key={b.id}
                className="flex flex-col gap-3 p-5 transition-colors hover:bg-page/40 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <ProBookingWhen
                    startsAt={b.startsAt}
                    clientName={b.client.displayName}
                    sessionType={b.sessionType}
                    durationMinutes={b.durationMinutes}
                  />
                  <p className="mt-0.5 text-sm font-medium text-ink-muted">
                    {b.price > 0 ? f.money(b.price, b.currency) : t("common.free")}
                    {b.isFollowUp && ` · ${t("booking.followUp")}`}
                  </p>
                  <Link
                    to={`/pro/bookings/${b.id}`}
                    className="inline-flex min-h-touch items-center text-sm font-semibold text-teal hover:underline"
                  >
                    {t("pro.openBooking")}
                    <span className="sr-only"> · {b.client.displayName}</span>
                  </Link>
                  {b.clientNote && (
                    <p className="mt-1 whitespace-pre-wrap border-l-2 border-l-teal bg-teal-soft/60 px-3 py-2 text-sm text-ink">
                      <span className="font-medium">{t("booking.note")}:</span> {b.clientNote}
                    </p>
                  )}
                </div>
                <ProRowActions
                  b={{ ...b, clientName: b.client.displayName }}
                  actions={actions}
                  onMove={() => setMoving(b)}
                />
              </li>
            ))}
          </ul>
          {actions.dialog}
          {moving && (
            <RescheduleDialog
              b={moving}
              endpoint={`/pro/bookings/${moving.id}/reschedule`}
              title={t("pro.moveTitle")}
              description={t("pro.moveBody", { name: moving.client.displayName })}
              successMessage={t("pro.moved")}
              timeZone={TIMEZONE_ADDIS}
              onClose={() => setMoving(null)}
              onMoved={actions.refresh}
            />
          )}
        </div>
      )}
    </Query>
  );
}

export interface ProRowBooking {
  id: string;
  status: string;
  sessionType: string;
  startsAt: string;
  endsAt: string;
  clientName: string;
  acceptDeadline: string | null;
  /** Stage O5: an organization's session (the organization changes or cancels it) */
  organization?: { name: string } | null;
}

/**
 * The buttons for one booking (PRO-05, PRO-09, PRO-18). Start session opens with the client's rule, 10 minutes
 * before the start. "Mark as missed" appears only once the server accepts it and the session can no longer be
 * joined, so it is never next to Start session. Each row's buttons wait for that row's own request.
 */
export function ProRowActions({
  b,
  actions,
  onMove,
}: {
  b: ProRowBooking;
  actions: ReturnType<typeof useProBookingActions>;
  onMove?: () => void;
}) {
  const { t } = useTranslation();
  const f = useFormat(TIMEZONE_ADDIS);
  const now = useNow(30_000);
  const busy = actions.busyId === b.id;
  const target = { id: b.id, clientName: b.clientName };
  const win = joinWindow(b);
  const online = ["VIDEO", "VOICE", "CHAT"].includes(b.sessionType);
  const joinable = online && now >= win.opensAt && now <= win.closesAt;
  const phoneNow = b.sessionType === "PHONE" && inPhoneWindow(b);
  const notStarted = new Date(b.startsAt).getTime() > now;
  const missedAllowed = canMarkMissed(b.startsAt) && !(online && now <= win.closesAt) && !phoneNow;
  const at = (iso: string) =>
    f.isToday(iso) ? `${f.time(iso)} ${t("common.today").toLowerCase()}` : `${f.time(iso)}, ${f.day(iso)}`;

  if (b.status === "PENDING_ACCEPT") {
    const late = !!b.acceptDeadline && new Date(b.acceptDeadline).getTime() <= now;
    return (
      <div className="flex flex-col gap-2 sm:items-end">
        {b.acceptDeadline && (
          <p className={`text-sm font-medium ${late ? "text-danger" : "text-warning"}`}>
            {late ? t("pro.acceptLate") : t("pro.acceptBy", { time: at(b.acceptDeadline) })}
          </p>
        )}
        {!late && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={busy}
              loading={actions.accept.isPending && actions.accept.variables === b.id}
              onClick={() => actions.accept.mutate(b.id)}
            >
              {t("pro.accept")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => actions.ask("decline", target)}
            >
              {t("pro.decline")}
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
      <StatusBadge family="booking" status={b.status} t={t} />
      {/* Stage O5: an organization's session; the organization changes or cancels it */}
      {b.organization && <Badge tone="navy">{t("orgBooking.through", { name: b.organization.name })}</Badge>}
      {b.status === "CONFIRMED" && online && joinable && (
        <Button asChild size="sm">
          <Link to={`/session/${b.id}`}>{t("session.startSession")}</Link>
        </Button>
      )}
      {b.status === "CONFIRMED" && online && now < win.opensAt && (
        <span className="text-sm text-ink-muted">
          {t("pro.startOpensAt", { time: f.time(new Date(win.opensAt)) })}
        </span>
      )}
      {b.status === "CONFIRMED" && phoneNow && <PhoneSessionPanel bookingId={b.id} />}
      {b.status === "CONFIRMED" && notStarted && !b.organization && (
        <>
          {onMove && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={onMove}>
              {t("pro.moveSession")}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            className="text-danger hover:bg-danger-soft"
            onClick={() => actions.ask("cancel", target)}
          >
            {t("pro.cancelSession")}
          </Button>
        </>
      )}
      {b.status === "CONFIRMED" && missedAllowed && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => actions.ask("no-show", target)}>
          {t("pro.markNoShow")}
        </Button>
      )}
    </div>
  );
}

interface LedgerLine {
  id: string;
  type: string;
  amount: number;
  currency: string;
  description: string | null;
  createdAt: string;
  bookingId: string | null;
  sessionStartsAt: string | null;
  sessionType: string | null;
  split: LedgerSplitDto | null;
}
interface Earnings {
  balance: { ETB: number; USD: number };
  withdraw: WithdrawDto;
  terms: PayoutTermsDto;
  payoutAccount: PayoutAccountDto | null;
  minPayoutEtb: number;
  ledger: LedgerLine[];
  hasMore: boolean;
  payouts: PayoutDto[];
}

/**
 * Earnings (PRO-12, PRO-13, PRO-08, PRO-19): balance, what can be withdrawn now and what is still waiting,
 * the saved payout account, payout history with the fee and reasons, and the ledger in pages.
 */
export function ProEarningsPage() {
  const { t } = useTranslation();
  useSeo(t("pro.earnings"));
  const qc = useQueryClient();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const q = useInfiniteQuery({
    queryKey: ["pro-earnings"],
    queryFn: ({ pageParam }) => api.get<Earnings>("/pro/earnings", { page: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.hasMore ? all.length : undefined),
  });
  const [payoutOpen, setPayoutOpen] = React.useState(false);
  const [accountOpen, setAccountOpen] = React.useState(false);
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.isError && !q.data) return <LoadError headingLevel={1} onRetry={q.refetch} />;
  const first = q.data!.pages[0]!;
  const ledger = q.data!.pages.flatMap((p) => p.ledger);
  const min = first.minPayoutEtb;
  const account = first.payoutAccount;
  const canRequest = !!account && first.withdraw.available >= min;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["pro-earnings"] });
    void qc.invalidateQueries({ queryKey: ["pro-dashboard"] });
  };
  const lineLabel = (e: LedgerLine) => {
    const kind =
      e.type === "SESSION_EARNING" && e.description === "Missed session"
        ? t("pro.ledgerTypes.MISSED")
        : t(`pro.ledgerTypes.${e.type}`, { defaultValue: e.description ?? e.type });
    return e.sessionStartsAt && e.sessionType
      ? `${kind} · ${t("pro.ledgerSessionOn", { type: t(`sessionTypes.${e.sessionType}`), date: fmt.date(e.sessionStartsAt) })}`
      : kind;
  };

  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("pro.earnings")} description={t("common.addisTime")} />

      <div className="flex flex-col justify-between gap-4 border border-white/10 bg-[#243E54] p-6 text-white shadow-soft dark:bg-[#162330] sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-white/75">{t("pro.balance")}</p>
          <p className="mt-1.5 text-3xl font-bold tabular-nums text-white">
            {fmt.money(first.balance.ETB, "ETB")}
          </p>
          {first.balance.USD > 0 && (
            <p className="mt-0.5 text-sm text-white/80">+ {fmt.money(first.balance.USD, "USD")}</p>
          )}
          <WithdrawSummary w={first.withdraw} terms={first.terms} />
          {first.withdraw.available < min && (
            <p className="mt-1 text-sm text-white/75">
              {t("pro.minPayout", { amount: fmt.money(min, "ETB") })}
            </p>
          )}
        </div>
        <Button size="lg" className="rounded-full" disabled={!canRequest} onClick={() => setPayoutOpen(true)}>
          <Wallet className="h-5 w-5" aria-hidden />
          {t("pro.requestPayout")}
        </Button>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_1.35fr]">
        <div className="space-y-6">
          <ProPanel
            title={t("payouts.accountTitle")}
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
              <p className="text-sm text-ink-muted">{t("payouts.noAccount")}</p>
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
              <p className="mt-1 text-sm text-ink-muted">{t("pro.ledgerEmptyBody")}</p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-line">
                {ledger.map((e) => (
                  <li key={e.id} className="flex justify-between gap-3 py-2.5 text-sm first:pt-0 last:pb-0">
                    <span className="min-w-0">
                      <span className="text-ink">{lineLabel(e)}</span>
                      <SplitNote split={e.split} currency={e.currency} />
                      <span className="block text-xs text-ink-muted">{fmt.date(e.createdAt)}</span>
                    </span>
                    <span
                      className={`shrink-0 font-semibold tabular-nums ${e.amount < 0 ? "text-danger" : "text-success"}`}
                    >
                      {fmt.money(e.amount, e.currency, { signed: true })}
                    </span>
                  </li>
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

      <OrgSessionsPanel />

      {account && (
        <PayoutDialog
          open={payoutOpen}
          onOpenChange={setPayoutOpen}
          path="/pro/payouts"
          available={first.withdraw.available}
          minPayoutEtb={min}
          terms={first.terms}
          account={account}
          onDone={refresh}
        />
      )}
      <AccountDialog
        open={accountOpen}
        onOpenChange={setAccountOpen}
        path="/pro/payout-account"
        onSaved={refresh}
      />
    </div>
  );
}

/** Organization sessions are paid to the organization, which pays its members (stage O6). */
function OrgSessionsPanel() {
  const { t } = useTranslation();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const q = useQuery({
    queryKey: ["pro-org-sessions"],
    queryFn: () => api.get<ProOrgSessionDto[]>("/pro/org-sessions"),
  });
  if (!q.data?.length) return null;
  return (
    <ProPanel title={t("orgMoney.memberSessionsTitle")} icon={Building2}>
      <p className="text-sm text-ink-muted">{t("orgMoney.memberSessionsBody")}</p>
      <ul className="mt-3 divide-y divide-line">
        {q.data.map((s) => (
          <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm last:pb-0">
            <span className="min-w-0">
              <span className="text-ink">
                {t(`sessionTypes.${s.sessionType}`)} · {t("orgFees.minutes", { count: s.durationMinutes })}
              </span>
              <span className="block text-xs text-ink-muted">{fmt.dateTime(s.startsAt)}</span>
            </span>
            <span className="text-xs font-medium text-ink-muted">
              {t("orgMoney.paidThrough", { name: s.organization })}
              {s.status === "NO_SHOW" && ` · ${t("pro.ledgerTypes.MISSED")}`}
            </span>
          </li>
        ))}
      </ul>
    </ProPanel>
  );
}
