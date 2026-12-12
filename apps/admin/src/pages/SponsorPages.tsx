// Sponsored sessions and discount codes (Prompt 20).
// SponsorsAdminPage: platform admins manage sponsors, money, programs, requests and discount codes.
// SponsorPortalPage: a sponsor's staff see their balance, decide requests and read reports (no client data).
import { formatDate, formatMoney, type Paginated, type ProfessionalCardDto } from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarClock,
  CalendarCheck,
  HeartHandshake,
  Info,
  KeyRound,
  Layers,
  type LucideIcon,
  Plus,
  ShieldCheck,
  TicketPercent,
  Users,
  Wallet,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { DataTable } from "../components/DataTable";
import { api } from "../lib/api";
import { LoadError } from "../components/Query";
import { errMsg } from "../lib/errors";

const etb = (n: number) => formatMoney(n, "ETB");

interface Program {
  id: string;
  name: string;
  description: string | null;
  eligibility: string | null;
  maxSessionsPerClient: number;
  subsidyPercent: number;
  isActive: boolean;
  professionalIds?: string[];
}
interface Sponsor {
  id: string;
  name: string;
  kind: "NGO" | "COMPANY" | "DONOR";
  contactEmail: string;
  balanceEtb: number;
  isActive: boolean;
  userId: string | null;
  programs: Program[];
}
interface Application {
  id: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  sessionsUsed: number;
  createdAt: string;
  programName: string;
  sponsor: string;
}
interface Report {
  approvedClients: number;
  totals: { sessionsFunded: number; amountUsedEtb: number; upcomingSessions: number; reservedEtb: number };
  lines: {
    programId: string;
    programName: string;
    month: string;
    sessionsFunded: number;
    amountUsedEtb: number;
    upcomingSessions: number;
    reservedEtb: number;
  }[];
}

// ---------------- Shared pieces ----------------
function Applications() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = React.useState<Application["status"]>("PENDING");
  const q = useQuery({
    queryKey: ["applications", status],
    queryFn: () => api.get<Application[]>("/sponsorship-applications", { status }),
  });
  // Sponsorship decisions move a sponsor's money: they ask first (SAF-11)
  const [deciding, setDeciding] = React.useState<{ id: string; approve: boolean; program: string } | null>(
    null,
  );
  const decide = useMutation({
    mutationFn: (p: { id: string; approve: boolean }) =>
      api.post(`/sponsorship-applications/${p.id}/decide`, { approve: p.approve }),
    onSuccess: () => {
      setDeciding(null);
      toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["applications"] });
    },
  });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border border-line bg-surface p-4 shadow-soft">
        <div className="w-48">
          <Field label={t("admin.status")}>
            <Select value={status} onChange={(e) => setStatus(e.target.value as Application["status"])}>
              {(["PENDING", "APPROVED", "REJECTED"] as const).map((s) => (
                <option key={s} value={s}>
                  {t(`sponsor.status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="flex items-center gap-2 text-xs font-medium text-ink-muted">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal" aria-hidden />
          <span>{t("sponsorAdmin.noClientData")}</span>
        </p>
      </div>
      {q.isLoading ? (
        <Spinner label={t("common.loading")} />
      ) : q.isError && !q.data ? (
        <LoadError onRetry={q.refetch} />
      ) : !q.data?.length ? (
        <div className="border border-line bg-surface py-10 shadow-soft">
          <EmptyState title={t("sponsorAdmin.noRequests")} />
        </div>
      ) : (
        <ul className="grid items-stretch gap-4 lg:grid-cols-2">
          {q.data.map((a) => {
            const topAccent =
              a.status === "APPROVED"
                ? "border-t-teal"
                : a.status === "PENDING"
                  ? "border-t-warning"
                  : "border-t-line-strong";
            return (
              <li key={a.id} className="flex">
                <article
                  className={`flex w-full flex-col justify-between border border-line border-t-4 bg-surface shadow-soft ${topAccent}`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-page/55 px-4 py-3">
                      <p className="font-bold text-navy">
                        {a.programName}{" "}
                        <span className="text-xs font-medium text-ink-muted">· {a.sponsor}</span>
                      </p>
                      <span className="text-xs text-ink-muted">{formatDate(a.createdAt)}</span>
                    </div>
                    <div className="p-4">
                      <p className="whitespace-pre-wrap border-l-2 border-l-teal/40 bg-page/40 px-3 py-2 text-sm text-ink">
                        {a.reason}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-line bg-page/30 px-4 py-3">
                    {a.status === "PENDING" ? (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="rounded-full px-4"
                          onClick={() => {
                            decide.reset();
                            setDeciding({ id: a.id, approve: true, program: a.programName });
                          }}
                        >
                          {t("admin.approve")}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="rounded-full px-4"
                          onClick={() => {
                            decide.reset();
                            setDeciding({ id: a.id, approve: false, program: a.programName });
                          }}
                        >
                          {t("admin.reject")}
                        </Button>
                      </div>
                    ) : (
                      <Badge tone={a.status === "APPROVED" ? "success" : "neutral"}>
                        {t(`sponsor.status.${a.status}`)}{" "}
                        {a.status === "APPROVED" && `· ${t("sponsorAdmin.used", { count: a.sessionsUsed })}`}
                      </Badge>
                    )}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={!!deciding}
        onOpenChange={(o) => !o && !decide.isPending && setDeciding(null)}
        title={deciding?.approve ? t("admin.approveApplicationTitle") : t("admin.rejectApplicationTitle")}
        description={
          deciding?.approve
            ? t("admin.approveApplicationBody", { program: deciding.program })
            : t("admin.rejectApplicationBody")
        }
        confirmLabel={deciding?.approve ? t("admin.approve") : t("admin.reject")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone={deciding?.approve ? "default" : "danger"}
        loading={decide.isPending}
        error={decide.isError ? errMsg(decide.error) : null}
        onConfirm={() => deciding && decide.mutate(deciding)}
      />
    </div>
  );
}

function ReportView({ report }: { report: Report }) {
  const { t } = useTranslation();
  const tiles: { label: string; value: string | number; icon: LucideIcon }[] = [
    { label: t("sponsorAdmin.sessionsFunded"), value: report.totals.sessionsFunded, icon: CalendarCheck },
    { label: t("sponsorAdmin.amountUsed"), value: etb(report.totals.amountUsedEtb), icon: BarChart3 },
    { label: t("sponsorAdmin.upcoming"), value: report.totals.upcomingSessions, icon: CalendarClock },
    { label: t("sponsorAdmin.reserved"), value: etb(report.totals.reservedEtb), icon: Wallet },
    { label: t("sponsorAdmin.approvedClients"), value: report.approvedClients, icon: Users },
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {tiles.map((x) => (
          <div
            key={x.label}
            className="flex items-start justify-between gap-2 border border-line border-t-2 border-t-teal bg-surface p-4 shadow-soft"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">{x.label}</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-navy">{x.value}</p>
            </div>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-teal-soft text-teal-dark">
              <x.icon className="h-4 w-4" aria-hidden />
            </span>
          </div>
        ))}
      </div>
      <div className="border border-line bg-surface shadow-soft">
        <DataTable
          rows={report.lines.map((l) => ({ ...l, id: `${l.programId}-${l.month}` }))}
          emptyTitle={t("sponsorAdmin.noSessions")}
          columns={[
            { key: "month", header: t("sponsorAdmin.month"), render: (r) => r.month },
            { key: "program", header: t("sponsorAdmin.program"), render: (r) => r.programName },
            { key: "funded", header: t("sponsorAdmin.sessionsFunded"), render: (r) => r.sessionsFunded },
            { key: "used", header: t("sponsorAdmin.amountUsed"), render: (r) => etb(r.amountUsedEtb) },
            { key: "upcoming", header: t("sponsorAdmin.upcoming"), render: (r) => r.upcomingSessions },
            { key: "reserved", header: t("sponsorAdmin.reserved"), render: (r) => etb(r.reservedEtb) },
          ]}
        />
      </div>
      <Alert tone="info" icon={Info} className="rounded-none border-l-4 border-l-teal">
        {t("sponsorAdmin.reportPrivacy")}
      </Alert>
    </div>
  );
}

// ---------------- Sponsor portal ----------------
export function SponsorPortalPage() {
  const { t } = useTranslation();
  const me = useQuery({
    queryKey: ["sponsor-me"],
    queryFn: () => api.get<{ name: string; balanceEtb: number; programs: Program[] }>("/sponsor/me"),
  });
  const report = useQuery({
    queryKey: ["sponsor-report"],
    queryFn: () => api.get<Report>("/sponsor/report"),
  });
  if (!me.data)
    return me.isError ? (
      <LoadError headingLevel={1} onRetry={me.refetch} />
    ) : (
      <Spinner label={t("common.loading")} className="py-24" />
    );
  return (
    <div className="space-y-6">
      {/* Executive dark balance & portal banner */}
      <header className="flex flex-col justify-between gap-4 border border-white/10 bg-[#243E54] p-6 text-white shadow-soft dark:bg-[#162330] sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-[#7AD3C8]">
            <HeartHandshake className="h-4 w-4" aria-hidden />
            {t("sponsorAdmin.portal")}
          </span>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">{me.data.name}</h1>
        </div>
        <div className="border border-white/15 bg-white/10 px-5 py-3.5 backdrop-blur-sm sm:text-right">
          <p className="text-xs font-bold uppercase tracking-wider text-[#7AD3C8]">
            {t("sponsorAdmin.balance")}
          </p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-white">{etb(me.data.balanceEtb)}</p>
        </div>
      </header>

      <Tabs defaultValue="report">
        <TabsList className="rounded-sm border border-line bg-surface p-1 shadow-soft">
          <TabsTrigger value="report" className="rounded-sm">
            {t("sponsorAdmin.report")}
          </TabsTrigger>
          <TabsTrigger value="requests" className="rounded-sm">
            {t("sponsorAdmin.requests")}
          </TabsTrigger>
          <TabsTrigger value="programs" className="rounded-sm">
            {t("sponsorAdmin.programs")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="report" className="mt-5">
          {report.data ? (
            <ReportView report={report.data} />
          ) : report.isError ? (
            <LoadError headingLevel={3} onRetry={report.refetch} />
          ) : (
            <Spinner label={t("common.loading")} />
          )}
        </TabsContent>
        <TabsContent value="requests" className="mt-5">
          <Applications />
        </TabsContent>
        <TabsContent value="programs" className="mt-5 space-y-4">
          <ul className="grid gap-4 md:grid-cols-2">
            {me.data.programs.map((p) => (
              <li
                key={p.id}
                className={`border border-line border-t-4 bg-surface p-5 shadow-soft ${
                  p.isActive ? "border-t-teal" : "border-t-line-strong"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-teal-soft text-teal-dark">
                      <Layers className="h-4 w-4" aria-hidden />
                    </span>
                    <p className="font-bold text-navy">{p.name}</p>
                  </div>
                  {!p.isActive && <Badge tone="neutral">{t("sponsorAdmin.paused")}</Badge>}
                </div>
                <p className="mt-3 text-sm text-ink-muted">
                  {t("sponsorAdmin.programLine", {
                    percent: p.subsidyPercent,
                    count: p.maxSessionsPerClient,
                  })}
                </p>
              </li>
            ))}
          </ul>
          <Alert tone="info" icon={Info} className="rounded-none border-l-4 border-l-teal">
            {t("sponsorAdmin.changesByHealConnect")}
          </Alert>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------- Platform admin ----------------
export function SponsorsAdminPage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <header className="border border-line border-l-4 border-l-teal bg-surface p-5 shadow-soft">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-dark">
          <HeartHandshake className="h-4 w-4" aria-hidden />
          {t("admin.title")}
        </span>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy">{t("sponsor.title")}</h1>
      </header>

      <Tabs defaultValue="sponsors">
        <TabsList className="rounded-sm border border-line bg-surface p-1 shadow-soft">
          <TabsTrigger value="sponsors" className="rounded-sm">
            {t("sponsorAdmin.sponsors")}
          </TabsTrigger>
          <TabsTrigger value="requests" className="rounded-sm">
            {t("sponsorAdmin.requests")}
          </TabsTrigger>
          <TabsTrigger value="codes" className="rounded-sm">
            {t("sponsorAdmin.codes")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="sponsors" className="mt-5">
          <SponsorsList />
        </TabsContent>
        <TabsContent value="requests" className="mt-5">
          <Applications />
        </TabsContent>
        <TabsContent value="codes" className="mt-5">
          <DiscountCodes />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SponsorsList() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-sponsors"], queryFn: () => api.get<Sponsor[]>("/admin/sponsors") });
  const [creating, setCreating] = React.useState(false);
  const [topUp, setTopUp] = React.useState<Sponsor | null>(null);
  const [login, setLogin] = React.useState<Sponsor | null>(null);
  const [program, setProgram] = React.useState<{ sponsor: Sponsor; program?: Program } | null>(null);
  const [report, setReport] = React.useState<Sponsor | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin-sponsors"] });
  const toggleProgram = useMutation({
    mutationFn: (p: Program) => api.patch(`/admin/programs/${p.id}`, { isActive: !p.isActive }),
    onSuccess: refresh,
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button className="rounded-full px-5" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("sponsorAdmin.newSponsor")}
        </Button>
      </div>
      {q.isLoading ? (
        <Spinner label={t("common.loading")} />
      ) : q.isError && !q.data ? (
        <LoadError onRetry={q.refetch} />
      ) : !q.data?.length ? (
        <div className="border border-line bg-surface py-10 shadow-soft">
          <EmptyState title={t("sponsorAdmin.noSponsors")} />
        </div>
      ) : (
        <div className="space-y-4">
          {q.data.map((s) => (
            <section
              key={s.id}
              className="border border-line border-t-4 border-t-teal bg-surface shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-page/55 p-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-navy">{s.name}</h2>
                    <Badge tone="teal">{s.kind}</Badge>
                  </div>
                  <p className="mt-0.5 text-sm text-ink-muted">{s.contactEmail}</p>
                </div>
                <div className="text-end">
                  <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                    {t("sponsorAdmin.balance")}
                  </p>
                  <p className="mt-0.5 text-2xl font-bold tabular-nums text-navy">{etb(s.balanceEtb)}</p>
                </div>
              </div>

              <div className="space-y-4 p-5">
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" className="rounded-full px-4" onClick={() => setTopUp(s)}>
                    <Wallet className="h-3.5 w-3.5" aria-hidden />
                    {t("sponsorAdmin.topUp")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="rounded-full px-4"
                    onClick={() => setProgram({ sponsor: s })}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    {t("sponsorAdmin.newProgram")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="rounded-full px-4"
                    onClick={() => setReport(s)}
                  >
                    <BarChart3 className="h-3.5 w-3.5" aria-hidden />
                    {t("sponsorAdmin.report")}
                  </Button>
                  {!s.userId && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="rounded-full px-4"
                      onClick={() => setLogin(s)}
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden />
                      {t("sponsorAdmin.addLogin")}
                    </Button>
                  )}
                </div>

                {s.programs.length > 0 && (
                  <ul className="divide-y divide-line border border-line bg-page/30">
                    {s.programs.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3.5">
                        <div>
                          <p className="font-semibold text-navy">{p.name}</p>
                          <p className="text-xs text-ink-muted">
                            {t("sponsorAdmin.programLine", {
                              percent: p.subsidyPercent,
                              count: p.maxSessionsPerClient,
                            })}{" "}
                            · {t("sponsorAdmin.prosCount", { count: p.professionalIds?.length ?? 0 })}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="rounded-full"
                            onClick={() => setProgram({ sponsor: s, program: p })}
                          >
                            {t("sponsorAdmin.edit")}
                          </Button>
                          <Switch
                            checked={p.isActive}
                            onCheckedChange={() => toggleProgram.mutate(p)}
                            aria-label={`${t("facility.active")}: ${p.name}`}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          ))}
        </div>
      )}
      {creating && <SponsorDialog onClose={() => setCreating(false)} onDone={refresh} />}
      {topUp && <TopUpDialog sponsor={topUp} onClose={() => setTopUp(null)} onDone={refresh} />}
      {login && <LoginDialog sponsor={login} onClose={() => setLogin(null)} onDone={refresh} />}
      {program && <ProgramDialog {...program} onClose={() => setProgram(null)} onDone={refresh} />}
      {report && <AdminReportDialog sponsor={report} onClose={() => setReport(null)} />}
    </div>
  );
}

function SponsorDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [form, setForm] = React.useState({ name: "", kind: "NGO", contactEmail: "" });
  const save = useMutation({
    mutationFn: () => api.post("/admin/sponsors", form),
    onSuccess: () => (onDone(), onClose()),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("sponsorAdmin.newSponsor")}
      closeLabel={t("common.close")}
    >
      <div className="space-y-3">
        <Field label={t("facility.name")}>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t("admin.type")}>
          <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="NGO">NGO</option>
            <option value="COMPANY">{t("sponsorAdmin.company")}</option>
            <option value="DONOR">{t("sponsorAdmin.donor")}</option>
          </Select>
        </Field>
        <Field label={t("auth.email")}>
          <Input
            type="email"
            value={form.contactEmail}
            onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
          />
        </Field>
        <Button
          block
          loading={save.isPending}
          disabled={form.name.length < 2 || !form.contactEmail.includes("@")}
          onClick={() => save.mutate()}
        >
          {t("common.save")}
        </Button>
      </div>
    </Dialog>
  );
}

function TopUpDialog({
  sponsor,
  onClose,
  onDone,
}: {
  sponsor: Sponsor;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [amount, setAmount] = React.useState(0);
  const [note, setNote] = React.useState("");
  const save = useMutation({
    mutationFn: () => api.post(`/admin/sponsors/${sponsor.id}/top-up`, { amountEtb: amount, note }),
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      onDone();
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t("sponsorAdmin.topUp")} · ${sponsor.name}`}
      closeLabel={t("common.close")}
    >
      <div className="space-y-3">
        <Field label={t("sponsorAdmin.amountEtb")}>
          <Input
            type="number"
            min={1}
            value={amount || ""}
            onChange={(e) => setAmount(Math.round(Number(e.target.value)))}
          />
        </Field>
        <Field label={t("sponsorAdmin.note")} hint={t("sponsorAdmin.noteHint")}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button
          block
          loading={save.isPending}
          disabled={amount < 1 || note.trim().length < 3}
          onClick={() => save.mutate()}
        >
          {t("sponsorAdmin.topUp")}
        </Button>
      </div>
    </Dialog>
  );
}

function LoginDialog({
  sponsor,
  onClose,
  onDone,
}: {
  sponsor: Sponsor;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [email, setEmail] = React.useState("");
  const [tempPassword, setTempPassword] = React.useState("");
  const save = useMutation({
    mutationFn: () => api.post(`/admin/sponsors/${sponsor.id}/user`, { email, tempPassword }),
    onSuccess: () => {
      toast({ title: t("facility.adminCreated"), tone: "success" });
      onDone();
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t("sponsorAdmin.addLogin")} · ${sponsor.name}`}
      closeLabel={t("common.close")}
    >
      <div className="space-y-3">
        <Field label={t("auth.email")}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
        </Field>
        <Field label={t("admin.tempPassword")} hint={t("admin.tempPasswordHint")}>
          <Input value={tempPassword} onChange={(e) => setTempPassword(e.target.value)} autoComplete="off" />
        </Field>
        <Button
          block
          loading={save.isPending}
          disabled={!email.includes("@") || tempPassword.length < 10}
          onClick={() => save.mutate()}
        >
          {t("sponsorAdmin.addLogin")}
        </Button>
      </div>
    </Dialog>
  );
}

function ProgramDialog({
  sponsor,
  program,
  onClose,
  onDone,
}: {
  sponsor: Sponsor;
  program?: Program;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [form, setForm] = React.useState({
    name: program?.name ?? "",
    description: program?.description ?? "",
    eligibility: program?.eligibility ?? "",
    maxSessionsPerClient: program?.maxSessionsPerClient ?? 4,
    subsidyPercent: program?.subsidyPercent ?? 100,
  });
  const [pros, setPros] = React.useState<string[]>(program?.professionalIds ?? []);
  const [q, setQ] = React.useState("");
  const list = useQuery({
    queryKey: ["program-pros", q],
    queryFn: () =>
      api.get<Paginated<ProfessionalCardDto>>("/professionals", { q: q || undefined, pageSize: 20 }),
  });
  // Once created, a retry updates that programme instead of creating a second one (ADM-19)
  const createdId = React.useRef<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const body = { ...form, description: form.description || null, eligibility: form.eligibility || null };
      const existingId = program?.id ?? createdId.current;
      const p = existingId
        ? await api.patch<Program>(`/admin/programs/${existingId}`, body)
        : await api.post<Program>(`/admin/sponsors/${sponsor.id}/programs`, body);
      createdId.current = p.id;
      await api.put(`/admin/programs/${p.id}/professionals`, { professionalIds: pros });
    },
    onSuccess: () => {
      toast({ title: t("common.saved"), tone: "success" });
      onDone();
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={program ? program.name : `${t("sponsorAdmin.newProgram")} · ${sponsor.name}`}
      closeLabel={t("common.close")}
      className="sm:max-w-2xl"
    >
      <div className="space-y-3">
        <Field label={t("facility.name")}>
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label={t("admin.description")}>
          <Textarea
            rows={2}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>
        <Field label={t("sponsor.whoCanApply")}>
          <Input
            value={form.eligibility}
            onChange={(e) => setForm({ ...form, eligibility: e.target.value })}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("sponsorAdmin.subsidyPercent")} hint={t("sponsorAdmin.subsidyHint")}>
            <Input
              type="number"
              min={1}
              max={100}
              value={form.subsidyPercent}
              onChange={(e) => setForm({ ...form, subsidyPercent: Number(e.target.value) })}
            />
          </Field>
          <Field label={t("sponsorAdmin.maxSessions")}>
            <Input
              type="number"
              min={1}
              max={52}
              value={form.maxSessionsPerClient}
              onChange={(e) => setForm({ ...form, maxSessionsPerClient: Number(e.target.value) })}
            />
          </Field>
        </div>
        <Field
          label={t("sponsorAdmin.professionals")}
          hint={t("sponsorAdmin.selected", { count: pros.length })}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("admin.search")} />
        </Field>
        {list.isError && !list.data && <LoadError headingLevel={3} onRetry={list.refetch} />}
        <ul className="max-h-56 space-y-1 overflow-y-auto rounded-card border border-line p-2">
          {list.data?.items.map((p) => (
            <li key={p.id}>
              <Checkbox
                checked={pros.includes(p.id)}
                onCheckedChange={(v) =>
                  setPros(v === true ? [...pros, p.id] : pros.filter((x) => x !== p.id))
                }
                label={`${[p.title, p.fullName].filter(Boolean).join(" ")} · ${t(`types.${p.type}`)} · ${p.city}`}
              />
            </li>
          ))}
        </ul>
        <Button
          block
          loading={save.isPending}
          disabled={
            form.name.length < 3 ||
            form.subsidyPercent < 1 ||
            form.subsidyPercent > 100 ||
            form.maxSessionsPerClient < 1 ||
            pros.length === 0
          }
          onClick={() => save.mutate()}
        >
          {t("common.save")}
        </Button>
      </div>
    </Dialog>
  );
}

function AdminReportDialog({ sponsor, onClose }: { sponsor: Sponsor; onClose: () => void }) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["admin-sponsor-report", sponsor.id],
    queryFn: () => api.get<Report>(`/admin/sponsors/${sponsor.id}/report`),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t("sponsorAdmin.report")} · ${sponsor.name}`}
      closeLabel={t("common.close")}
      className="sm:max-w-4xl"
    >
      {q.data ? (
        <ReportView report={q.data} />
      ) : q.isError ? (
        <LoadError headingLevel={3} onRetry={q.refetch} />
      ) : (
        <Spinner label={t("common.loading")} />
      )}
    </Dialog>
  );
}

interface Code {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffEtb: number | null;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  isActive: boolean;
}

function DiscountCodes() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["codes"], queryFn: () => api.get<Code[]>("/admin/discount-codes") });
  const [creating, setCreating] = React.useState(false);
  const toggle = useMutation({
    mutationFn: (c: Code) => api.patch(`/admin/discount-codes/${c.id}`, { isActive: !c.isActive }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["codes"] }),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Alert tone="info" icon={TicketPercent} className="flex-1 rounded-none border-l-4 border-l-teal">
          {t("sponsorAdmin.codesFunding")}
        </Alert>
        <Button className="rounded-full px-5" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("sponsorAdmin.newCode")}
        </Button>
      </div>
      <div className="border border-line bg-surface shadow-soft">
        <DataTable
          rows={q.data}
          loading={q.isLoading}
          error={q.isError}
          onRetry={() => void q.refetch()}
          emptyTitle={t("sponsorAdmin.noCodes")}
          columns={[
            {
              key: "code",
              header: t("sponsor.code"),
              render: (c) => <code className="font-semibold">{c.code}</code>,
            },
            {
              key: "off",
              header: t("sponsor.discount"),
              render: (c) => (c.percentOff != null ? `${c.percentOff}%` : etb(c.amountOffEtb ?? 0)),
            },
            {
              key: "uses",
              header: t("sponsorAdmin.uses"),
              render: (c) => `${c.usedCount}${c.maxUses ? ` / ${c.maxUses}` : ""}`,
            },
            {
              key: "expires",
              header: t("sponsorAdmin.expires"),
              render: (c) => (c.expiresAt ? formatDate(c.expiresAt) : "—"),
            },
            {
              key: "active",
              header: t("facility.active"),
              render: (c) => (
                <Switch
                  checked={c.isActive}
                  onCheckedChange={() => toggle.mutate(c)}
                  aria-label={`${t("facility.active")}: ${c.code}`}
                />
              ),
            },
          ]}
        />
      </div>
      {creating && <CodeDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function CodeDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [code, setCode] = React.useState("");
  const [kind, setKind] = React.useState<"percent" | "amount">("percent");
  const [value, setValue] = React.useState(10);
  const [maxUses, setMaxUses] = React.useState<number | "">("");
  const [expires, setExpires] = React.useState("");
  const save = useMutation({
    mutationFn: () =>
      api.post("/admin/discount-codes", {
        code,
        percentOff: kind === "percent" ? value : null,
        amountOffEtb: kind === "amount" ? value : null,
        maxUses: maxUses === "" ? null : maxUses,
        expiresAt: expires ? new Date(`${expires}T23:59:59+03:00`).toISOString() : null,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["codes"] });
      onClose();
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("sponsorAdmin.newCode")}
      closeLabel={t("common.close")}
    >
      <div className="space-y-3">
        <Field label={t("sponsor.code")}>
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ""))}
          />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("admin.type")}>
            <Select value={kind} onChange={(e) => setKind(e.target.value as "percent" | "amount")}>
              <option value="percent">{t("sponsorAdmin.percent")}</option>
              <option value="amount">{t("sponsorAdmin.amountEtb")}</option>
            </Select>
          </Field>
          <Field label={t("sponsor.discount")}>
            <Input
              type="number"
              min={1}
              max={kind === "percent" ? 100 : 1000000}
              value={value}
              onChange={(e) => setValue(Math.round(Number(e.target.value)))}
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("sponsorAdmin.maxUses")} optionalLabel={t("common.optional")}>
            <Input
              type="number"
              min={1}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value ? Number(e.target.value) : "")}
            />
          </Field>
          <Field label={t("sponsorAdmin.expires")} optionalLabel={t("common.optional")}>
            <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          </Field>
        </div>
        <Button
          block
          loading={save.isPending}
          disabled={code.length < 3 || value < 1 || (kind === "percent" && value > 100)}
          onClick={() => save.mutate()}
        >
          {t("common.save")}
        </Button>
      </div>
    </Dialog>
  );
}
