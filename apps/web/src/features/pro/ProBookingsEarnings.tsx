// Professional bookings list (accept/decline, missed, start session) and earnings + payouts (Prompts 7, 8).
import {
  type BookingDto,
  formatDate,
  formatEthiopian,
  formatTime,
  payoutRequestSchema,
} from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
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
import { apiErrorMessage } from "../../lib/forms";
import { PhoneSessionPanel, inPhoneWindow } from "../session/PhoneSessionPanel";

export function ProBookingsPage() {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="text-2xl font-bold text-navy">{t("pro.bookings")}</h1>
      <Tabs defaultValue="upcoming" className="mt-4">
        <TabsList>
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

function ProBookingList({ scope }: { scope: "pending" | "upcoming" | "past" }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["pro-bookings", scope],
    queryFn: () => api.get<BookingDto[]>("/pro/bookings", { scope }),
  });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      api.post(`/pro/bookings/${id}/${action}`, {}),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["pro-bookings"] });
      void qc.invalidateQueries({ queryKey: ["pro-dashboard"] });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  if (q.isLoading) return <Skeleton className="h-40" />;
  if (!q.data?.length) return <EmptyState icon={CalendarCheck} title={t("bookings.emptyUpcoming")} />;
  const lng = i18n.language as "en" | "am" | "om";
  return (
    <Card className="p-0">
      <ul className="divide-y divide-line">
        {q.data.map((b) => {
          const started = new Date(b.startsAt).getTime() < Date.now();
          return (
            <li key={b.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-navy">
                  {formatTime(b.startsAt)} · {b.client.displayName}
                </p>
                <p className="text-sm text-ink-muted">
                  {formatDate(b.startsAt)} ({formatEthiopian(new Date(b.startsAt), lng)}) ·{" "}
                  {t(`sessionTypes.${b.sessionType}`)} · {t("common.minutes", { count: b.durationMinutes })}
                </p>
                {b.acceptDeadline && <p className="text-sm text-warning">{t("pro.manualHint")}</p>}
                {b.clientNote && (
                  <p className="mt-1 whitespace-pre-wrap rounded-lg bg-teal-soft px-3 py-2 text-sm text-ink">
                    <span className="font-medium">{t("booking.note")}:</span> {b.clientNote}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  tone={
                    b.status === "CONFIRMED"
                      ? "success"
                      : b.status === "PENDING_ACCEPT"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {t(`bookings.status.${b.status}`)}
                </Badge>
                {b.status === "PENDING_ACCEPT" && (
                  <>
                    <Button size="sm" onClick={() => act.mutate({ id: b.id, action: "accept" })}>
                      {t("pro.accept")}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => act.mutate({ id: b.id, action: "decline" })}
                    >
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
                {b.status === "CONFIRMED" && started && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => act.mutate({ id: b.id, action: "no-show" })}
                  >
                    {t("pro.markNoShow")}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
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
  const d = q.data!;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy">{t("pro.earnings")}</h1>
      <Card className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-sm text-ink-muted">{t("pro.balance")}</p>
          <p className="text-3xl font-bold text-navy">{d.balance.ETB.toLocaleString()} ETB</p>
          {d.balance.USD > 0 && <p className="text-ink-muted">+ ${d.balance.USD}</p>}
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
                  {p.amount.toLocaleString()} {p.currency} · {p.method} {p.accountNumberMasked}
                  <span className="block text-sm text-ink-muted">
                    {new Date(p.createdAt).toLocaleDateString()}
                  </span>
                </span>
                <Badge
                  tone={p.status === "PAID" ? "success" : p.status === "REJECTED" ? "danger" : "warning"}
                >
                  {p.status}
                </Badge>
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
                <span className="block text-ink-muted">{new Date(e.createdAt).toLocaleDateString()}</span>
              </span>
              <span className={e.amount < 0 ? "font-medium text-danger" : "font-medium text-success"}>
                {e.amount > 0 ? "+" : ""}
                {e.amount.toLocaleString()} {e.currency}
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
              <option value="TELEBIRR">telebirr</option>
              <option value="BANK">{t("pro.bank")}</option>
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
