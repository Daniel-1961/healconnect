// Call center console (FR-18, Prompt 14): find or create a caller, book for them, send a payment link,
// watch the booking live, manage support tickets (crisis first) and see call logs (no call content).
import {
  formatDate,
  formatMoney,
  formatTime,
  type FeeDto,
  type Paginated,
  type ProfessionalCardDto,
  type ProfessionalProfileDto,
  type SlotDayDto,
  normalizePhone,
} from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  Dialog,
  Drawer,
  EmptyState,
  Field,
  Input,
  PhoneInput,
  Select,
  type SlotDay,
  Spinner,
  StatusBadge,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  TimeSlotPicker,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Phone, Search, ShieldCheck } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { DataTable } from "../components/DataTable";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errMsg } from "../lib/errors";

const tone = (s: string) =>
  ["CONFIRMED", "COMPLETED", "SUCCESSFUL", "RESOLVED", "answered", "completed"].includes(s)
    ? "success"
    : [
          "HELD",
          "PENDING_ACCEPT",
          "PENDING",
          "WAITING_CLIENT",
          "IN_PROGRESS",
          "ringing",
          "in_progress",
        ].includes(s)
      ? "warning"
      : ["CANCELLED", "FAILED", "NO_SHOW", "ESCALATED", "missed", "no_answer", "failed"].includes(s)
        ? "danger"
        : "neutral";

interface CallerSummary {
  id: string;
  nickname: string;
  isAnonymous: boolean;
  language: string;
  phoneMasked: string | null;
  bookings: {
    id: string;
    status: string;
    sessionType: string;
    startsAt: string;
    price: number;
    currency: "ETB" | "USD";
    professional: string;
  }[];
  openTickets: { id: string; number: number; subject: string; status: string; isCrisis: boolean }[];
}

export default function SupportPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [online, setOnline] = React.useState(false);
  const status = useMutation({
    mutationFn: (v: boolean) => api.post<{ online: boolean }>("/agent/status", { online: v }),
    onSuccess: (r) => setOnline(r.online),
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-navy">{t("admin.callCenter")}</h1>
        {user?.role === "SUPPORT_AGENT" && (
          <Switch checked={online} onCheckedChange={(v) => status.mutate(v)} label={t("cc.available")} />
        )}
      </div>
      <CrisisBanner />
      <Tabs
        value={
          ["caller", "tickets", "calls"].includes(params.get("tab") ?? "") ? params.get("tab")! : "caller"
        }
        onValueChange={(v) => setParams({ tab: v }, { replace: true })}
      >
        <TabsList>
          <TabsTrigger value="caller">{t("cc.tabCaller")}</TabsTrigger>
          <TabsTrigger value="tickets">{t("cc.tabTickets")}</TabsTrigger>
          <TabsTrigger value="calls">{t("cc.tabCalls")}</TabsTrigger>
        </TabsList>
        <TabsContent value="caller">
          <CallerTab />
        </TabsContent>
        <TabsContent value="tickets">
          <TicketsTab />
        </TabsContent>
        <TabsContent value="calls">
          <CallsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function CrisisBanner() {
  const { t } = useTranslation();
  const lines = useQuery({
    queryKey: ["crisis-lines"],
    queryFn: () => api.get<{ lines: { phone: string; name: string }[] }>("/crisis-lines"),
    staleTime: 300_000,
  });
  const first = lines.data?.lines[0];
  if (!first) return null;
  return (
    <Alert tone="danger" icon={AlertTriangle}>
      {t("cc.crisisHint", { phone: `${first.name} ${first.phone}` })}
    </Alert>
  );
}

// ---------------- Caller ----------------
function CallerTab() {
  const { t } = useTranslation();
  const [phone, setPhone] = React.useState("+251");
  const [searched, setSearched] = React.useState<string | null>(null);
  const [client, setClient] = React.useState<CallerSummary | null>(null);
  const [ticketOpen, setTicketOpen] = React.useState(false);
  const lookup = useMutation({
    mutationFn: (p: string) => api.get<{ client: CallerSummary | null }>("/agent/callers", { phone: p }),
    onSuccess: (r, p) => {
      setSearched(p);
      setClient(r.client);
    },
  });
  const normalized = normalizePhone(phone);
  const valid = /^\+[1-9]\d{7,14}$/.test(normalized);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,380px)_1fr]">
      <div className="space-y-4">
        <Card className="p-4">
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) lookup.mutate(normalized);
            }}
          >
            <Field label={t("cc.callerPhone")} className="flex-1">
              <PhoneInput value={phone} onValueChange={setPhone} autoComplete="off" />
            </Field>
            <Button type="submit" disabled={!valid} loading={lookup.isPending}>
              <Search className="h-4 w-4" aria-hidden />
              {t("cc.find")}
            </Button>
          </form>
          {lookup.isError && <p className="mt-2 text-sm text-danger">{errMsg(lookup.error)}</p>}
        </Card>
        {searched && !client && <CreateClient phone={searched} onCreated={setClient} />}
        {client && <CallerCard client={client} onNewTicket={() => setTicketOpen(true)} />}
      </div>
      <div className="min-w-0">
        {client ? (
          <BookForCaller key={client.id} clientId={client.id} onBooked={() => lookup.mutate(searched!)} />
        ) : (
          <EmptyState title={t("cc.bookFor")} description={t("admin.nicknameOnly")} />
        )}
      </div>
      <NewTicketDialog
        open={ticketOpen}
        onOpenChange={setTicketOpen}
        clientId={client?.id}
        callerPhone={searched ?? undefined}
      />
    </div>
  );
}

function CreateClient({ phone, onCreated }: { phone: string; onCreated: (c: CallerSummary) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [nickname, setNickname] = React.useState("");
  const [language, setLanguage] = React.useState("am");
  const [consent, setConsent] = React.useState(false);
  const create = useMutation({
    mutationFn: () =>
      api.post<{ client: CallerSummary }>("/agent/clients", {
        phone,
        nickname: nickname.trim() || undefined,
        language,
        consent,
      }),
    onSuccess: (r) => {
      toast({ title: t("cc.clientCreated"), tone: "success" });
      onCreated(r.client);
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Card className="space-y-3 p-4">
      <p className="text-ink-muted">{t("cc.noAccount")}</p>
      <Field label={t("cc.nicknameOptional")}>
        <Input value={nickname} maxLength={40} onChange={(e) => setNickname(e.target.value)} />
      </Field>
      <Field label={t("cc.language")}>
        <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="am">አማርኛ</option>
          <option value="om">Afaan Oromoo</option>
          <option value="en">English</option>
        </Select>
      </Field>
      <Alert tone="info" icon={ShieldCheck}>
        {t("cc.privacyScript")}
      </Alert>
      <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} label={t("cc.consent")} />
      <Button block disabled={!consent} loading={create.isPending} onClick={() => create.mutate()}>
        {t("cc.createClient")}
      </Button>
    </Card>
  );
}

function CallerCard({ client, onNewTicket }: { client: CallerSummary; onNewTicket: () => void }) {
  const { t } = useTranslation();
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-lg font-semibold text-navy">{client.nickname}</p>
          <p className="text-sm text-ink-muted">
            {client.phoneMasked} · {client.language.toUpperCase()}{" "}
            {client.isAnonymous && <>· {t("cc.anonymous")}</>}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={onNewTicket}>
          {t("cc.newTicket")}
        </Button>
      </div>
      <div>
        <h3 className="mb-1 text-sm font-semibold text-ink">{t("cc.recentBookings")}</h3>
        {client.bookings.length === 0 ? (
          <p className="text-sm text-ink-muted">{t("cc.noBookings")}</p>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {client.bookings.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 py-1.5">
                <span>
                  {formatDate(b.startsAt)} {formatTime(b.startsAt)} · {b.professional}
                </span>
                <StatusBadge family="booking" status={b.status} t={t} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {client.openTickets.length > 0 && (
        <div>
          <h3 className="mb-1 text-sm font-semibold text-ink">{t("cc.openTickets")}</h3>
          <ul className="space-y-1 text-sm">
            {client.openTickets.map((tk) => (
              <li key={tk.id} className="flex items-center gap-2">
                {tk.isCrisis && <Badge tone="danger">{t("cc.crisis")}</Badge>}#{tk.number} {tk.subject}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function slotDays(days: SlotDayDto[]): SlotDay[] {
  return days.map((d) => {
    const noon = new Date(`${d.date}T12:00:00+03:00`);
    return {
      date: d.date,
      weekdayLabel: noon.toLocaleDateString("en-US", { weekday: "short", timeZone: "Africa/Addis_Ababa" }),
      dayLabel: noon.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "Africa/Addis_Ababa",
      }),
      ethiopianLabel: d.ethiopianDate.replace(/,\s*\d{4}$/, ""),
      slots: d.slots.map((s) => ({ startsAt: s.startsAt, label: formatTime(s.startsAt) })),
    };
  });
}

function BookForCaller({ clientId, onBooked }: { clientId: string; onBooked: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [q, setQ] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [proId, setProId] = React.useState<string | null>(null);
  const [fee, setFee] = React.useState<FeeDto | null>(null);
  const [date, setDate] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(null);
  const [bookingId, setBookingId] = React.useState<string | null>(null);
  const [linkSent, setLinkSent] = React.useState(false);
  // ADM-16: the SMS failed but the booking exists; the agent can read this link to the caller
  const [linkIssue, setLinkIssue] = React.useState<{ message: string; checkoutUrl: string | null } | null>(
    null,
  );

  React.useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  const list = useQuery({
    queryKey: ["cc-pros", query],
    queryFn: () =>
      api.get<Paginated<ProfessionalCardDto>>("/professionals", {
        q: query || undefined,
        pageSize: 8,
        sort: "next_available",
      }),
    enabled: !proId,
  });
  const profile = useQuery({
    queryKey: ["cc-pro", proId],
    queryFn: () => api.get<ProfessionalProfileDto>(`/professionals/${proId}`),
    enabled: !!proId,
  });
  const fees = (profile.data?.fees ?? []).filter((f) => f.sessionType !== "IN_PERSON" || profile.data?.city);
  React.useEffect(() => {
    if (fees.length && !fee) setFee(fees.find((f) => f.sessionType === "PHONE") ?? fees[0]!);
  }, [fees, fee]);
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const slots = useQuery({
    queryKey: ["cc-slots", proId, fee?.durationMinutes],
    queryFn: () =>
      api.get<{ days: SlotDayDto[] }>(`/professionals/${proId}/slots`, {
        from: today,
        days: 14,
        durationMinutes: fee!.durationMinutes,
      }),
    enabled: !!proId && !!fee,
  });
  const book = useMutation({
    mutationFn: () =>
      api.post<{
        booking: { id: string };
        linkSent: boolean;
        checkoutUrl: string | null;
        linkError: { code: string; message: string } | null;
      }>("/agent/bookings", {
        clientId,
        professionalId: proId,
        sessionType: fee!.sessionType,
        durationMinutes: fee!.durationMinutes,
        startsAt: slot,
        currency: "ETB",
      }),
    onSuccess: (r) => {
      setBookingId(r.booking.id);
      setLinkSent(r.linkSent);
      if (r.linkSent) toast({ title: t("cc.linkSent"), tone: "success" });
      if (r.linkError) setLinkIssue({ message: r.linkError.message, checkoutUrl: r.checkoutUrl });
      onBooked();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });

  const reset = () => {
    setProId(null);
    setFee(null);
    setDate(null);
    setSlot(null);
    setBookingId(null);
    setLinkSent(false);
    setLinkIssue(null);
  };

  if (bookingId)
    return <LiveBooking bookingId={bookingId} linkSent={linkSent} linkIssue={linkIssue} onNew={reset} />;

  return (
    <Card className="space-y-4 p-4">
      <h2 className="text-lg font-semibold text-navy">{t("cc.bookFor")}</h2>
      {!proId ? (
        <>
          <Field label={t("cc.searchPros")}>
            <Input value={q} onChange={(e) => setQ(e.target.value)} />
          </Field>
          {list.isLoading ? (
            <Spinner label={t("common.loading")} />
          ) : (
            <ul className="divide-y divide-line">
              {list.data?.items.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="font-medium">{[p.title, p.fullName].filter(Boolean).join(" ")}</p>
                    <p className="truncate text-sm text-ink-muted">
                      {t(`types.${p.type}`)} · {p.languages.join(", ").toUpperCase()} ·{" "}
                      {p.specializations
                        .map((s) => s.name)
                        .slice(0, 2)
                        .join(", ")}
                    </p>
                    <p className="text-sm text-ink-muted">
                      {p.fromPriceEtb != null && formatMoney(p.fromPriceEtb, "ETB")}
                      {p.nextAvailableAt &&
                        ` · ${formatDate(p.nextAvailableAt)} ${formatTime(p.nextAvailableAt)}`}
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setProId(p.id)}>
                    {t("cc.choose")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : !profile.data ? (
        <Spinner label={t("common.loading")} />
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 rounded-card bg-teal-soft p-3">
            <span className="font-medium">
              {[profile.data.title, profile.data.fullName].filter(Boolean).join(" ")}
            </span>
            <Button size="sm" variant="ghost" onClick={reset}>
              {t("cc.change")}
            </Button>
          </div>
          <Field label={`${t("cc.sessionType")} · ${t("cc.length")}`}>
            <Select
              value={fee ? `${fee.sessionType}:${fee.durationMinutes}` : ""}
              onChange={(e) => {
                const [st, d] = e.target.value.split(":");
                setFee(fees.find((f) => f.sessionType === st && f.durationMinutes === Number(d)) ?? null);
                setSlot(null);
              }}
            >
              {fees.map((f) => (
                <option
                  key={`${f.sessionType}:${f.durationMinutes}`}
                  value={`${f.sessionType}:${f.durationMinutes}`}
                >
                  {t(`sessionTypes.${f.sessionType}`)} · {t("common.minutes", { count: f.durationMinutes })} ·{" "}
                  {formatMoney(f.priceEtb, "ETB")}
                </option>
              ))}
            </Select>
          </Field>
          {slots.isLoading ? (
            <Spinner label={t("common.loading")} />
          ) : (
            <TimeSlotPicker
              days={slotDays(slots.data?.days ?? [])}
              selectedDate={date ?? slots.data?.days.find((d) => d.slots.length)?.date ?? null}
              onSelectDate={(d) => {
                setDate(d);
                setSlot(null);
              }}
              selectedSlot={slot}
              onSelectSlot={setSlot}
              emptyLabel={t("cc.noSlots")}
              label={t("cc.pickTime")}
              slotsLabel={t("booking.timesLabel")}
            />
          )}
          <Button block disabled={!slot || !fee} loading={book.isPending} onClick={() => book.mutate()}>
            {fee && fee.priceEtb > 0 ? t("cc.bookAndSend") : t("cc.book")}
          </Button>
        </>
      )}
    </Card>
  );
}

interface LiveStatus {
  id: string;
  status: string;
  startsAt: string;
  holdExpiresAt: string | null;
  price: number;
  currency: "ETB" | "USD";
  sessionType: string;
  professional: string;
  paymentStatus: string | null;
}

function LiveBooking({
  bookingId,
  linkSent,
  linkIssue,
  onNew,
}: {
  bookingId: string;
  linkSent: boolean;
  linkIssue: { message: string; checkoutUrl: string | null } | null;
  onNew: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["cc-booking", bookingId],
    queryFn: () => api.get<LiveStatus>(`/agent/bookings/${bookingId}`),
    // Live status while the caller pays
    refetchInterval: (query) =>
      ["HELD", "PENDING_ACCEPT"].includes(query.state.data?.status ?? "HELD") ? 4000 : false,
  });
  const [resent, setResent] = React.useState(false);
  const resend = useMutation({
    mutationFn: () => api.post(`/agent/bookings/${bookingId}/payment-link`),
    onSuccess: () => (setResent(true), toast({ title: t("cc.linkSent"), tone: "success" })),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const b = q.data;
  return (
    <Card className="space-y-3 p-4" aria-live="polite">
      <h2 className="text-lg font-semibold text-navy">{t("cc.liveStatus")}</h2>
      {!b ? (
        <Spinner label={t("common.loading")} />
      ) : (
        <>
          <div className="flex items-center gap-2">
            <StatusBadge family="booking" status={b.status} t={t} />
            {b.paymentStatus && (
              <span className="text-sm text-ink-muted">
                {t("cc.payment")}: <StatusBadge family="payment" status={b.paymentStatus} t={t} />
              </span>
            )}
          </div>
          <p>
            {b.professional} · {t(`sessionTypes.${b.sessionType}`)} · {formatDate(b.startsAt)}{" "}
            {formatTime(b.startsAt)} · {formatMoney(b.price, b.currency)}
          </p>
          {b.status === "HELD" && b.holdExpiresAt && (
            <p className="text-sm text-ink-muted">
              {t("cc.holdEnds", { time: formatTime(b.holdExpiresAt) })}
            </p>
          )}
          {(linkSent || resent) && b.status === "HELD" && <Alert tone="success">{t("cc.linkSent")}</Alert>}
          {linkIssue && !resent && b.status === "HELD" && (
            <Alert tone="warning">
              <p>{linkIssue.message}</p>
              {linkIssue.checkoutUrl && (
                <p className="mt-1 break-all font-mono text-xs">{linkIssue.checkoutUrl}</p>
              )}
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            {b.status === "HELD" && (
              <Button variant="secondary" loading={resend.isPending} onClick={() => resend.mutate()}>
                {t("cc.resendLink")}
              </Button>
            )}
            <Button variant="ghost" onClick={onNew}>
              {t("cc.newBooking")}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

// ---------------- Tickets ----------------
interface TicketRow {
  id: string;
  number: number;
  subject: string;
  status: string;
  priority: string;
  isCrisis: boolean;
  channel: string;
  callerPhone: string | null;
  updatedAt: string;
  clientNickname: string | null;
  agent: string | null;
}

const OPEN = "OPEN,IN_PROGRESS,WAITING_CLIENT,ESCALATED";
const DONE = "RESOLVED,CLOSED";

function TicketsTab() {
  const { t } = useTranslation();
  const [status, setStatus] = React.useState(OPEN);
  const [q, setQ] = React.useState("");
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const list = useQuery({
    queryKey: ["cc-tickets", status, q],
    queryFn: () => api.get<TicketRow[]>("/agent/tickets", { status, q: q.trim() || undefined }),
    refetchInterval: 10_000,
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t("admin.status")}>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value={OPEN}>{t("cc.openOnly")}</option>
            <option value={DONE}>{t("cc.closedOnly")}</option>
            <option value={`${OPEN},${DONE}`}>{t("admin.all")}</option>
          </Select>
        </Field>
        <Field label={t("admin.search")} className="min-w-48 flex-1">
          <Input value={q} onChange={(e) => setQ(e.target.value)} />
        </Field>
        <Button onClick={() => setCreating(true)}>{t("cc.newTicket")}</Button>
      </div>
      <DataTable
        rows={list.data}
        loading={list.isLoading}
        error={list.isError}
        onRetry={() => void list.refetch()}
        emptyTitle={t("cc.noTickets")}
        onRowClick={(r) => setOpenId(r.id)}
        columns={[
          {
            key: "subject",
            header: t("cc.subject"),
            render: (r) => (
              <span className={`flex items-center gap-2 ${r.isCrisis ? "font-semibold text-danger" : ""}`}>
                {r.isCrisis && (
                  <Badge tone="danger" icon={AlertTriangle}>
                    {t("cc.crisis")}
                  </Badge>
                )}
                #{r.number} {r.subject}
              </span>
            ),
          },
          {
            key: "client",
            header: t("admin.client"),
            render: (r) => r.clientNickname ?? (r.callerPhone ? `•••• ${r.callerPhone.slice(-4)}` : "—"),
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => <StatusBadge family="ticket" status={r.status} t={t} />,
          },
          { key: "channel", header: t("cc.channel"), render: (r) => r.channel },
          { key: "agent", header: t("cc.assignTo"), render: (r) => r.agent ?? t("cc.unassigned") },
          {
            key: "updated",
            header: t("cc.updated"),
            render: (r) => `${formatDate(r.updatedAt)} ${formatTime(r.updatedAt)}`,
          },
        ]}
      />
      {openId && <TicketDrawer id={openId} onClose={() => setOpenId(null)} />}
      <NewTicketDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

interface TicketDetail {
  ticket: {
    id: string;
    number: number;
    subject: string;
    status: string;
    isCrisis: boolean;
    assignedAgentId: string | null;
    channel: string;
  };
  messages: { id: string; body: string; mine: boolean; isInternal?: boolean; createdAt: string }[];
}

function TicketDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [body, setBody] = React.useState("");
  const [internal, setInternal] = React.useState(false);
  const q = useQuery({
    queryKey: ["cc-ticket", id],
    queryFn: () => api.get<TicketDetail>(`/support/tickets/${id}/messages`),
    refetchInterval: 8000,
  });
  const agents = useQuery({
    queryKey: ["cc-agents"],
    queryFn: () => api.get<{ id: string; displayName: string; isOnline: boolean }[]>("/agent/agents"),
    staleTime: 60_000,
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["cc-ticket", id] });
    void qc.invalidateQueries({ queryKey: ["cc-tickets"] });
  };
  const patch = useMutation({
    mutationFn: (p: Record<string, unknown>) => api.patch(`/agent/tickets/${id}`, p),
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      refresh();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const send = useMutation({
    mutationFn: () => api.post(`/support/tickets/${id}/messages`, { body, isInternal: internal }),
    onSuccess: () => {
      setBody("");
      refresh();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const tk = q.data?.ticket;
  // Changes that hide a ticket or take it from a colleague ask first (SAF-11, ADM-08)
  const [asking, setAsking] = React.useState<
    { kind: "clearCrisis" } | { kind: "takeOver"; name: string } | { kind: "close"; status: string } | null
  >(null);
  const assignee = agents.data?.find((a) => a.id === tk?.assignedAgentId)?.displayName;
  const askCopy = !asking
    ? null
    : asking.kind === "clearCrisis"
      ? { title: t("cc.clearCrisisTitle"), body: t("cc.clearCrisisBody"), confirm: t("cc.clearCrisis") }
      : asking.kind === "takeOver"
        ? {
            title: t("cc.takeOverTitle"),
            body: t("cc.takeOverBody", { name: asking.name }),
            confirm: t("cc.takeOver"),
          }
        : {
            title: t("cc.closeTitle", { status: t(`cc.statuses.${asking.status}`) }),
            body: t("cc.closeBody"),
            confirm: t(`cc.statuses.${asking.status}`),
          };
  const confirmAsk = () => {
    if (!asking) return;
    const body =
      asking.kind === "clearCrisis"
        ? { isCrisis: false }
        : asking.kind === "takeOver"
          ? { assignToMe: true }
          : { status: asking.status };
    patch.mutate(body, { onSettled: () => setAsking(null) });
  };
  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      title={tk ? `#${tk.number} ${tk.subject}` : t("common.loading")}
      closeLabel={t("common.close")}
      side="right"
    >
      {!tk ? (
        <Spinner label={t("common.loading")} />
      ) : (
        <div className="space-y-4">
          {tk.isCrisis && (
            <Alert tone="danger" icon={AlertTriangle}>
              {t("cc.crisis")}
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("admin.status")}>
              <Select
                value={tk.status}
                disabled={patch.isPending}
                onChange={(e) =>
                  ["RESOLVED", "CLOSED"].includes(e.target.value)
                    ? setAsking({ kind: "close", status: e.target.value })
                    : patch.mutate({ status: e.target.value })
                }
              >
                {["OPEN", "IN_PROGRESS", "WAITING_CLIENT", "ESCALATED", "RESOLVED", "CLOSED"].map((s) => (
                  <option key={s} value={s}>
                    {t(`cc.statuses.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("cc.assignTo")}>
              <Select
                value={tk.assignedAgentId ?? ""}
                onChange={(e) => patch.mutate({ assignTo: e.target.value || null })}
              >
                <option value="">{t("cc.unassigned")}</option>
                {agents.data?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.displayName}
                    {a.isOnline ? " ●" : ""}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={patch.isPending}
              onClick={() =>
                tk.assignedAgentId
                  ? setAsking({ kind: "takeOver", name: assignee ?? t("cc.unassigned") })
                  : patch.mutate({ assignToMe: true })
              }
            >
              {t("cc.takeIt")}
            </Button>
            {tk.status !== "ESCALATED" && (
              <Button size="sm" variant="secondary" onClick={() => patch.mutate({ status: "ESCALATED" })}>
                {t("cc.escalate")}
              </Button>
            )}
            <Button
              size="sm"
              variant={tk.isCrisis ? "ghost" : "danger"}
              disabled={patch.isPending}
              onClick={() =>
                tk.isCrisis ? setAsking({ kind: "clearCrisis" }) : patch.mutate({ isCrisis: true })
              }
            >
              {tk.isCrisis ? t("cc.clearCrisis") : t("cc.markCrisis")}
            </Button>
          </div>
          <ul className="max-h-[45vh] space-y-2 overflow-y-auto">
            {q.data!.messages.map((m) => (
              <li
                key={m.id}
                className={`rounded-card p-3 text-sm ${m.isInternal ? "border border-dashed border-warning bg-warning/5" : m.mine ? "bg-teal-soft" : "bg-page"}`}
              >
                {m.isInternal && (
                  <p className="mb-1 text-xs font-semibold text-warning">{t("cc.internal")}</p>
                )}
                <p className="whitespace-pre-wrap">{m.body}</p>
                <p className="mt-1 text-xs text-ink-muted">{`${formatDate(m.createdAt)} ${formatTime(m.createdAt)}`}</p>
              </li>
            ))}
          </ul>
          <div className="space-y-2">
            <Textarea
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              aria-label={internal ? t("cc.internalNote") : t("cc.reply")}
              placeholder={internal ? t("cc.internalNote") : t("cc.reply")}
            />
            <div className="flex items-center justify-between gap-2">
              <Checkbox
                checked={internal}
                onCheckedChange={(v) => setInternal(v === true)}
                label={t("cc.internalNote")}
              />
              <Button disabled={!body.trim()} loading={send.isPending} onClick={() => send.mutate()}>
                {t("cc.send")}
              </Button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={!!asking}
        onOpenChange={(o) => !o && !patch.isPending && setAsking(null)}
        title={askCopy?.title ?? ""}
        description={askCopy?.body}
        confirmLabel={askCopy?.confirm ?? t("common.submit")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone={asking?.kind === "clearCrisis" ? "danger" : "default"}
        loading={patch.isPending}
        onConfirm={confirmAsk}
      />
    </Drawer>
  );
}

function NewTicketDialog({
  open,
  onOpenChange,
  clientId,
  callerPhone,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  clientId?: string;
  callerPhone?: string;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [subject, setSubject] = React.useState("");
  const [note, setNote] = React.useState("");
  const [isCrisis, setIsCrisis] = React.useState(false);
  const create = useMutation({
    mutationFn: () =>
      api.post("/agent/tickets", { subject, note: note || undefined, isCrisis, clientId, callerPhone }),
    onSuccess: () => {
      toast({ title: t("cc.ticketCreated"), tone: "success" });
      setSubject("");
      setNote("");
      setIsCrisis(false);
      onOpenChange(false);
      void qc.invalidateQueries({ queryKey: ["cc-tickets"] });
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("cc.newTicket")} closeLabel={t("common.close")}>
      <div className="space-y-3">
        <Field label={t("cc.subject")}>
          <Input value={subject} maxLength={120} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field label={t("cc.note")}>
          <Textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Checkbox
          checked={isCrisis}
          onCheckedChange={(v) => setIsCrisis(v === true)}
          label={t("cc.crisis")}
        />
        <Button
          block
          disabled={subject.trim().length < 3}
          loading={create.isPending}
          onClick={() => create.mutate()}
        >
          {t("cc.newTicket")}
        </Button>
      </div>
    </Dialog>
  );
}

// ---------------- Call log ----------------
interface CallRow {
  id: string;
  direction: "INBOUND" | "OUTBOUND" | "BRIDGED";
  status: string;
  durationSec: number;
  createdAt: string;
  agent: string | null;
  bookingId: string | null;
  isProxy: boolean;
}

function CallsTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [logOpen, setLogOpen] = React.useState(false);
  const [direction, setDirection] = React.useState("INBOUND");
  const [result, setResult] = React.useState("answered");
  const [minutes, setMinutes] = React.useState(5);
  const q = useQuery({
    queryKey: ["cc-calls"],
    queryFn: () => api.get<CallRow[]>("/agent/call-logs"),
    refetchInterval: 15_000,
  });
  const log = useMutation({
    mutationFn: () =>
      api.post("/agent/call-logs", {
        direction,
        status: result,
        durationSec: Math.max(0, Math.round(minutes * 60)),
      }),
    onSuccess: () => {
      toast({ title: t("cc.callLogged"), tone: "success" });
      setLogOpen(false);
      void qc.invalidateQueries({ queryKey: ["cc-calls"] });
    },
  });
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-muted">{t("cc.noContent")}</p>
        <Button variant="secondary" onClick={() => setLogOpen(true)}>
          <Phone className="h-4 w-4" aria-hidden />
          {t("cc.logCall")}
        </Button>
      </div>
      <DataTable
        rows={q.data}
        loading={q.isLoading}
        error={q.isError}
        onRetry={() => void q.refetch()}
        emptyTitle={t("cc.noCalls")}
        columns={[
          {
            key: "when",
            header: t("admin.date"),
            render: (r) => `${formatDate(r.createdAt)} ${formatTime(r.createdAt)}`,
          },
          {
            key: "dir",
            header: t("cc.direction"),
            render: (r) => (r.isProxy ? t("cc.viaProxy") : t(`cc.directions.${r.direction}`)),
          },
          {
            key: "status",
            header: t("admin.status"),
            render: (r) => <Badge tone={tone(r.status)}>{r.status}</Badge>,
          },
          { key: "len", header: t("cc.duration"), render: (r) => mmss(r.durationSec) },
          { key: "agent", header: t("admin.actor"), render: (r) => r.agent ?? "—" },
          {
            key: "booking",
            header: t("admin.bookings"),
            render: (r) => (r.bookingId ? r.bookingId.slice(0, 8).toUpperCase() : "—"),
          },
        ]}
      />
      <Dialog open={logOpen} onOpenChange={setLogOpen} title={t("cc.logCall")} closeLabel={t("common.close")}>
        <div className="space-y-3">
          <Field label={t("cc.direction")}>
            <Select value={direction} onChange={(e) => setDirection(e.target.value)}>
              <option value="INBOUND">{t("cc.directions.INBOUND")}</option>
              <option value="OUTBOUND">{t("cc.directions.OUTBOUND")}</option>
            </Select>
          </Field>
          <Field label={t("cc.callResult")}>
            <Select value={result} onChange={(e) => setResult(e.target.value)}>
              {(["answered", "missed", "callback"] as const).map((r) => (
                <option key={r} value={r}>
                  {t(`cc.results.${r}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={`${t("cc.duration")} (min)`}>
            <Input
              type="number"
              min={0}
              max={600}
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            />
          </Field>
          <Button block loading={log.isPending} onClick={() => log.mutate()}>
            {t("cc.logCall")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
