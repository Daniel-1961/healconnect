// Professional bookings list (accept/decline, move, cancel, missed, start session) and earnings + payouts
// (Prompts 7, 8, PRO-06). Times are Addis Ababa time with the Ethiopian clock under them.
import { type BookingDto, PAYOUT_METHODS, TIMEZONE_ADDIS, payoutRequestSchema } from "@healconnect/shared";
import {
  Alert,
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  StatusBadge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Wallet } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { RescheduleDialog } from "../booking/RescheduleDialog";
import { PhoneSessionPanel, inPhoneWindow } from "../session/PhoneSessionPanel";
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
  return (
    <div>
      <PageHeader title={t("pro.bookings")} />
      <Tabs defaultValue="upcoming">
        <TabsList className="flex-wrap">
          <TabsTrigger value="pending">{t("bookings.status.PENDING_ACCEPT")}</TabsTrigger>
          <TabsTrigger value="upcoming">{t("bookings.upcoming")}</TabsTrigger>
          <TabsTrigger value="past">{t("bookings.past")}</TabsTrigger>
        </TabsList>
        {(["pending", "upcoming", "past"] as const).map((s) => (
          <TabsContent key={s} value={s}>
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
  const q = useQuery({
    queryKey: ["pro-bookings", scope],
    queryFn: () => api.get<BookingDto[]>("/pro/bookings", { scope }),
  });
  const actions = useProBookingActions();
  const [moving, setMoving] = React.useState<BookingDto | null>(null);
  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.isError)
    return (
      <ErrorState
        headingLevel={2}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  if (!q.data?.length) {
    const [title, body] = EMPTY[scope];
    return (
      <EmptyState
        headingLevel={2}
        icon={CalendarCheck}
        title={t(title)}
        description={body ? t(body) : undefined}
      />
    );
  }
  return (
    <Card className="p-0">
      <ul className="divide-y divide-line">
        {q.data.map((b) => {
          const target = { id: b.id, clientName: b.client.displayName };
          const notStarted = new Date(b.startsAt).getTime() > Date.now();
          return (
            <li key={b.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <ProBookingWhen
                  startsAt={b.startsAt}
                  clientName={b.client.displayName}
                  sessionType={b.sessionType}
                  durationMinutes={b.durationMinutes}
                />
                {b.acceptDeadline && <p className="text-sm text-warning">{t("pro.manualHint")}</p>}
                {b.clientNote && (
                  <p className="mt-1 whitespace-pre-wrap rounded-lg bg-teal-soft px-3 py-2 text-sm text-ink">
                    <span className="font-medium">{t("booking.note")}:</span> {b.clientNote}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge family="booking" status={b.status} t={t} />
                {b.status === "PENDING_ACCEPT" && (
                  <>
                    <Button
                      size="sm"
                      onClick={() => actions.accept.mutate(b.id)}
                      loading={actions.accept.isPending && actions.accept.variables === b.id}
                    >
                      {t("pro.accept")}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => actions.ask("decline", target)}>
                      {t("pro.decline")}
                    </Button>
                  </>
                )}
                {b.status === "CONFIRMED" && ["VIDEO", "VOICE", "CHAT"].includes(b.sessionType) && (
                  <Button asChild size="sm">
                    <Link to={`/session/${b.id}`}>{t("session.startSession")}</Link>
                  </Button>
                )}
                {b.status === "CONFIRMED" && b.sessionType === "PHONE" && inPhoneWindow(b) && (
                  <PhoneSessionPanel bookingId={b.id} />
                )}
                {b.status === "CONFIRMED" && notStarted && (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => setMoving(b)}>
                      {t("pro.moveSession")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-danger hover:bg-danger-soft"
                      onClick={() => actions.ask("cancel", target)}
                    >
                      {t("pro.cancelSession")}
                    </Button>
                  </>
                )}
                {b.status === "CONFIRMED" && canMarkMissed(b.startsAt) && (
                  <Button size="sm" variant="ghost" onClick={() => actions.ask("no-show", target)}>
                    {t("pro.markNoShow")}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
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
    </Card>
  );
}

interface Earnings {
  balance: { ETB: number; USD: number };
  ledger: {
    id: string;
    type: string;
    amount: number;
    currency: string;
    description: string | null;
    createdAt: string;
  }[];
  payouts: {
    id: string;
    amount: number;
    currency: string;
    method: string;
    accountNumberMasked: string;
    status: string;
    createdAt: string;
  }[];
}

export function ProEarningsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const fmt = useFormat(TIMEZONE_ADDIS);
  const q = useQuery({ queryKey: ["pro-earnings"], queryFn: () => api.get<Earnings>("/pro/earnings") });
  const [open, setOpen] = React.useState(false);
  const [f, setF] = React.useState({
    amountEtb: "",
    method: "TELEBIRR",
    accountName: "",
    accountNumber: "",
    bankName: "",
  });
  const [error, setError] = React.useState<string>();
  const request = useMutation({
    mutationFn: () => {
      const parsed = payoutRequestSchema.parse({
        ...f,
        amountEtb: Number(f.amountEtb),
        bankName: f.bankName || undefined,
      });
      return api.post("/pro/payouts", parsed);
    },
    onSuccess: () => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["pro-earnings"] });
      toast({ title: t("common.saved"), tone: "success" });
    },
    onError: (e) => setError(apiErrorMessage(t, e)),
  });
  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.isError || !q.data)
    return (
      <ErrorState
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  const d = q.data;
  return (
    <div className="space-y-6">
      <PageHeader title={t("pro.earnings")} className="mb-0" />
      <Card className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm text-ink-muted">{t("pro.balance")}</p>
          <p className="text-3xl font-bold text-navy">{fmt.money(d.balance.ETB, "ETB")}</p>
          {d.balance.USD > 0 && <p className="text-ink-muted">+ {fmt.money(d.balance.USD, "USD")}</p>}
        </div>
        <Button size="lg" disabled={d.balance.ETB < 100} onClick={() => setOpen(true)}>
          <Wallet className="h-5 w-5" aria-hidden />
          {t("pro.requestPayout")}
        </Button>
      </Card>
      <Card>
        <h2 className="text-lg font-semibold text-navy">{t("pro.payoutHistory")}</h2>
        {d.payouts.length === 0 ? (
          <p className="mt-2 text-ink-muted">—</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {d.payouts.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-3">
                <span>
                  {fmt.money(p.amount, p.currency)} · {p.method} {p.accountNumberMasked}
                  <span className="block text-sm text-ink-muted">{fmt.date(p.createdAt)}</span>
                </span>
                <StatusBadge family="payout" status={p.status} t={t} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card>
        <ul className="divide-y divide-line">
          {d.ledger.map((e) => (
            <li key={e.id} className="flex justify-between py-2 text-sm">
              <span>
                {e.description ?? e.type}
                <span className="block text-ink-muted">{fmt.date(e.createdAt)}</span>
              </span>
              <span className={e.amount < 0 ? "font-medium text-danger" : "font-medium text-success"}>
                {fmt.money(e.amount, e.currency, { signed: true })}
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("pro.requestPayout")}
        closeLabel={t("common.close")}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(undefined);
            try {
              request.mutate();
            } catch {
              setError(t("validation.required"));
            }
          }}
        >
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label={`${t("booking.price")} (ETB)`}>
            <Input
              type="number"
              inputMode="numeric"
              min={100}
              max={d.balance.ETB}
              value={f.amountEtb}
              onChange={(e) => setF({ ...f, amountEtb: e.target.value })}
            />
          </Field>
          <Field label={t("pro.payoutMethod")}>
            <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
              {PAYOUT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m === "BANK" ? t("pro.bank") : "telebirr"}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("account.name")}>
            <Input value={f.accountName} onChange={(e) => setF({ ...f, accountName: e.target.value })} />
          </Field>
          <Field label={f.method === "BANK" ? t("pro.accountNumber") : t("pro.telebirrNumber")}>
            <Input value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value })} />
          </Field>
          {f.method === "BANK" && (
            <Field label={t("pro.bank")}>
              <Input value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} />
            </Field>
          )}
          <Button type="submit" block loading={request.isPending}>
            {t("common.submit")}
          </Button>
        </form>
      </Dialog>
    </div>
  );
}
