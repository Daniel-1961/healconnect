// Sponsored sessions and discount codes (Prompt 20).
// SponsorsAdminPage: platform admins manage sponsors, money, programs, requests and discount codes.
// SponsorPortalPage: a sponsor's staff see their balance, decide requests and read reports (no client data).
import { formatDate, formatMoney, type Paginated, type ProfessionalCardDto } from "@healconnect/shared";
import {
  Alert,
  Badge,
  Button,
  Card,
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
import { Plus } from "lucide-react";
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
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <Field label={t("admin.status")}>
          <Select value={status} onChange={(e) => setStatus(e.target.value as Application["status"])}>
            {(["PENDING", "APPROVED", "REJECTED"] as const).map((s) => (
              <option key={s} value={s}>
                {t(`sponsor.status.${s}`)}
              </option>
            ))}
          </Select>
        </Field>
        <p className="text-sm text-ink-muted">{t("sponsorAdmin.noClientData")}</p>
      </div>
      {q.isLoading ? (
        <Spinner label={t("common.loading")} />
      ) : q.isError && !q.data ? (
        <LoadError onRetry={q.refetch} />
      ) : !q.data?.length ? (
        <EmptyState title={t("sponsorAdmin.noRequests")} />
      ) : (
        <ul className="space-y-2">
          {q.data.map((a) => (
            <li key={a.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium text-navy">
                    {a.programName} <span className="text-sm font-normal text-ink-muted">· {a.sponsor}</span>
                  </p>
                  <span className="text-sm text-ink-muted">{formatDate(a.createdAt)}</span>
                </div>
                <p className="whitespace-pre-wrap text-ink">{a.reason}</p>
                {a.status === "PENDING" ? (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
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
              </Card>
            </li>
          ))}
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
  const tiles = [
    { label: t("sponsorAdmin.sessionsFunded"), value: report.totals.sessionsFunded },
    { label: t("sponsorAdmin.amountUsed"), value: etb(report.totals.amountUsedEtb) },
    { label: t("sponsorAdmin.upcoming"), value: report.totals.upcomingSessions },
    { label: t("sponsorAdmin.reserved"), value: etb(report.totals.reservedEtb) },
    { label: t("sponsorAdmin.approvedClients"), value: report.approvedClients },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((x) => (
          <Card key={x.label} className="p-4">
            <p className="text-sm text-ink-muted">{x.label}</p>
            <p className="mt-1 text-2xl font-semibold text-navy">{x.value}</p>
          </Card>
        ))}
      </div>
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
      <p className="text-sm text-ink-muted">{t("sponsorAdmin.reportPrivacy")}</p>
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h1 className="text-2xl font-bold text-navy">{me.data.name}</h1>
        <Card className="px-4 py-2">
          <p className="text-sm text-ink-muted">{t("sponsorAdmin.balance")}</p>
          <p className="text-xl font-semibold text-navy">{etb(me.data.balanceEtb)}</p>
        </Card>
      </div>
      <Tabs defaultValue="report">
        <TabsList>
          <TabsTrigger value="report">{t("sponsorAdmin.report")}</TabsTrigger>
          <TabsTrigger value="requests">{t("sponsorAdmin.requests")}</TabsTrigger>
          <TabsTrigger value="programs">{t("sponsorAdmin.programs")}</TabsTrigger>
        </TabsList>
        <TabsContent value="report">
          {report.data ? (
            <ReportView report={report.data} />
          ) : report.isError ? (
            <LoadError headingLevel={3} onRetry={report.refetch} />
          ) : (
            <Spinner label={t("common.loading")} />
          )}
        </TabsContent>
        <TabsContent value="requests">
          <Applications />
        </TabsContent>
        <TabsContent value="programs">
          <ul className="space-y-2">
            {me.data.programs.map((p) => (
              <li key={p.id}>
                <Card className="p-4">
                  <p className="font-medium text-navy">
                    {p.name} {!p.isActive && <Badge>{t("sponsorAdmin.paused")}</Badge>}
                  </p>
                  <p className="text-sm text-ink-muted">
                    {t("sponsorAdmin.programLine", {
                      percent: p.subsidyPercent,
                      count: p.maxSessionsPerClient,
                    })}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-muted">{t("sponsorAdmin.changesByHealConnect")}</p>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------- Platform admin ----------------
export function SponsorsAdminPage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("sponsor.title")}</h1>
      <Tabs defaultValue="sponsors">
        <TabsList>
          <TabsTrigger value="sponsors">{t("sponsorAdmin.sponsors")}</TabsTrigger>
          <TabsTrigger value="requests">{t("sponsorAdmin.requests")}</TabsTrigger>
          <TabsTrigger value="codes">{t("sponsorAdmin.codes")}</TabsTrigger>
        </TabsList>
        <TabsContent value="sponsors">
          <SponsorsList />
        </TabsContent>
        <TabsContent value="requests">
          <Applications />
        </TabsContent>
        <TabsContent value="codes">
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
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("sponsorAdmin.newSponsor")}
        </Button>
      </div>
      {q.isLoading ? (
        <Spinner label={t("common.loading")} />
      ) : q.isError && !q.data ? (
        <LoadError onRetry={q.refetch} />
      ) : !q.data?.length ? (
        <EmptyState title={t("sponsorAdmin.noSponsors")} />
      ) : (
        q.data.map((s) => (
          <Card key={s.id} className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-lg font-semibold text-navy">
                  {s.name} <Badge>{s.kind}</Badge>
                </p>
                <p className="text-sm text-ink-muted">{s.contactEmail}</p>
              </div>
              <div className="text-end">
                <p className="text-sm text-ink-muted">{t("sponsorAdmin.balance")}</p>
                <p className="text-xl font-semibold text-navy">{etb(s.balanceEtb)}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setTopUp(s)}>
                {t("sponsorAdmin.topUp")}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setProgram({ sponsor: s })}>
                {t("sponsorAdmin.newProgram")}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setReport(s)}>
                {t("sponsorAdmin.report")}
              </Button>
              {!s.userId && (
                <Button size="sm" variant="ghost" onClick={() => setLogin(s)}>
                  {t("sponsorAdmin.addLogin")}
                </Button>
              )}
            </div>
            {s.programs.length > 0 && (
              <ul className="divide-y divide-line rounded-card border border-line">
                {s.programs.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-sm text-ink-muted">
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
          </Card>
        ))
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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Alert className="flex-1">{t("sponsorAdmin.codesFunding")}</Alert>
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("sponsorAdmin.newCode")}
        </Button>
      </div>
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
