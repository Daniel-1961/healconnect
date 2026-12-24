// Settings (commission, call center number, cancellation policy, crisis lines, support agents) and audit log.
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Switch,
  Textarea,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { DataTable, fmtDate } from "../components/DataTable";
import { Query } from "../components/Query";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errMsg } from "../lib/errors";

interface Settings {
  commissionPercent: number;
  callCenterNumber: string;
  cancellationPolicy: { fullRefundHours: number; halfRefundHours: number; maxReschedules: number };
  /** Shown to professionals applying for an organization; empty until someone lists them (stage O7) */
  orgDocumentSuggestions: string[];
}
interface CrisisLine {
  id: string;
  name: string;
  phone: string;
  description: string | null;
  available: string | null;
  sortOrder: number;
  isActive: boolean;
}

type NumKey = "commissionPercent" | "fullRefundHours" | "halfRefundHours" | "maxReschedules";
// Limits from the API (admin settings schema). An empty field is "not set" and blocks saving, never 0 (ADM-12).
const LIMITS: Record<NumKey, [number, number]> = {
  commissionPercent: [0, 50],
  fullRefundHours: [0, 168],
  halfRefundHours: [0, 168],
  maxReschedules: [0, 10],
};

export function SettingsPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["admin-settings"], queryFn: () => api.get<Settings>("/admin/settings") });
  const [s, setS] = React.useState<
    (Record<NumKey, string> & { callCenterNumber: string; orgDocs: string }) | null
  >(null);
  React.useEffect(() => {
    if (q.data)
      setS({
        commissionPercent: String(q.data.commissionPercent),
        callCenterNumber: q.data.callCenterNumber,
        fullRefundHours: String(q.data.cancellationPolicy.fullRefundHours),
        halfRefundHours: String(q.data.cancellationPolicy.halfRefundHours),
        maxReschedules: String(q.data.cancellationPolicy.maxReschedules),
        orgDocs: (q.data.orgDocumentSuggestions ?? []).join("\n"),
      });
  }, [q.data]);
  const errorOf = (k: NumKey) => {
    if (!s) return undefined;
    const v = s[k].trim();
    const [min, max] = LIMITS[k];
    const n = Number(v);
    return v === "" ||
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      (k !== "commissionPercent" && !Number.isInteger(n))
      ? t("admin.numberRange", { min, max })
      : undefined;
  };
  const keys: NumKey[] = ["commissionPercent", "fullRefundHours", "halfRefundHours", "maxReschedules"];
  const orgDocs = (s?.orgDocs ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const orgDocsError =
    orgDocs.length > 15 || orgDocs.some((l) => l.length < 2 || l.length > 150)
      ? t("admin.orgDocsError")
      : undefined;
  const invalid = keys.some((k) => errorOf(k)) || !!orgDocsError;
  const save = useMutation({
    mutationFn: () =>
      api.put("/admin/settings", {
        commissionPercent: Number(s!.commissionPercent),
        callCenterNumber: s!.callCenterNumber,
        cancellationPolicy: {
          fullRefundHours: Number(s!.fullRefundHours),
          halfRefundHours: Number(s!.halfRefundHours),
          maxReschedules: Number(s!.maxReschedules),
        },
        orgDocumentSuggestions: orgDocs,
      }),
    onSuccess: () => toast({ title: t("common.saved"), tone: "success" }),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const canEdit = user?.role === "SUPER_ADMIN";
  const num = (k: NumKey, label: string) => (
    <Field label={label} error={errorOf(k)}>
      <Input
        type="number"
        inputMode="decimal"
        min={LIMITS[k][0]}
        max={LIMITS[k][1]}
        disabled={!canEdit}
        value={s![k]}
        onChange={(e) => setS({ ...s!, [k]: e.target.value })}
      />
    </Field>
  );
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy">{t("admin.settings")}</h1>
      {!s && <Query q={q}>{() => null}</Query>}
      {s && (
        <Card className="grid gap-4 sm:grid-cols-2">
          {num("commissionPercent", t("admin.commission"))}
          <Field label={t("admin.callCenterNumber")}>
            <Input
              disabled={!canEdit}
              value={s.callCenterNumber}
              onChange={(e) => setS({ ...s, callCenterNumber: e.target.value })}
            />
          </Field>
          {num("fullRefundHours", t("admin.fullRefundHours"))}
          {num("halfRefundHours", t("admin.halfRefundHours"))}
          {num("maxReschedules", t("admin.maxReschedules"))}
          <div className="sm:col-span-2">
            <Field label={t("admin.orgDocs")} hint={t("admin.orgDocsHint")} error={orgDocsError}>
              <Textarea
                rows={4}
                disabled={!canEdit}
                value={s.orgDocs}
                onChange={(e) => setS({ ...s, orgDocs: e.target.value })}
              />
            </Field>
          </div>
          {canEdit && (
            <div className="flex items-end">
              <Button onClick={() => save.mutate()} loading={save.isPending} disabled={invalid}>
                {t("common.save")}
              </Button>
            </div>
          )}
        </Card>
      )}
      <PayoutSettingsCard />
      <CrisisLines />
      <Agents />
    </div>
  );
}

interface PayoutSettings {
  holdHours: number;
  feePercent: number;
  transfersEnabled: boolean;
  autoDailyLimitEtb: number;
}
const PAYOUT_LIMITS = {
  holdHours: [0, 720],
  feePercent: [0, 20],
  autoDailyLimitEtb: [0, 1_000_000],
} as const;
type PayoutNum = keyof typeof PAYOUT_LIMITS;

/**
 * Payouts: the waiting period before earnings can be withdrawn, the transfer fee taken from each payout,
 * sending through Chapa transfers, and the daily amount each payee can withdraw without an admin.
 */
function PayoutSettingsCard() {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const canEdit = user?.role === "SUPER_ADMIN";
  const q = useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => api.get<{ payouts: PayoutSettings }>("/admin/settings"),
  });
  const [f, setF] = React.useState<(Record<PayoutNum, string> & { transfersEnabled: boolean }) | null>(null);
  React.useEffect(() => {
    if (q.data)
      setF({
        holdHours: String(q.data.payouts.holdHours),
        feePercent: String(q.data.payouts.feePercent),
        autoDailyLimitEtb: String(q.data.payouts.autoDailyLimitEtb),
        transfersEnabled: q.data.payouts.transfersEnabled,
      });
  }, [q.data]);
  const errorOf = (k: PayoutNum) => {
    if (!f) return undefined;
    const v = f[k].trim();
    const n = Number(v);
    const [min, max] = PAYOUT_LIMITS[k];
    return v === "" ||
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      (k !== "feePercent" && !Number.isInteger(n))
      ? t("admin.numberRange", { min, max })
      : undefined;
  };
  const invalid = (Object.keys(PAYOUT_LIMITS) as PayoutNum[]).some((k) => errorOf(k));
  const save = useMutation({
    mutationFn: () =>
      api.put("/admin/settings", {
        payouts: {
          holdHours: Number(f!.holdHours),
          feePercent: Number(f!.feePercent),
          autoDailyLimitEtb: Number(f!.autoDailyLimitEtb),
          transfersEnabled: f!.transfersEnabled,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin-settings"] });
      toast({ title: t("common.saved"), tone: "success" });
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  if (!f) return null;
  const num = (k: PayoutNum, label: string, hint: string) => (
    <Field label={label} hint={hint} error={errorOf(k)}>
      <Input
        type="number"
        inputMode="decimal"
        min={PAYOUT_LIMITS[k][0]}
        max={PAYOUT_LIMITS[k][1]}
        disabled={!canEdit}
        value={f[k]}
        onChange={(e) => setF({ ...f, [k]: e.target.value })}
      />
    </Field>
  );
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-navy">{t("admin.payoutSettings")}</h2>
        <p className="text-sm text-ink-muted">{t("admin.payoutSettingsBody")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {num("holdHours", t("admin.payoutHoldHours"), t("admin.payoutHoldHoursHint"))}
        {num("feePercent", t("admin.payoutFeePercent"), t("admin.payoutFeePercentHint"))}
        {num("autoDailyLimitEtb", t("admin.payoutAutoLimit"), t("admin.payoutAutoLimitHint"))}
      </div>
      <Switch
        checked={f.transfersEnabled}
        disabled={!canEdit}
        onCheckedChange={(v) => setF({ ...f, transfersEnabled: v })}
        label={t("admin.payoutTransfers")}
      />
      <p className="text-xs text-ink-muted">{t("admin.payoutTransfersHint")}</p>
      {f.transfersEnabled && Number(f.autoDailyLimitEtb) > 0 && (
        <Alert tone="info">{t("admin.payoutAutoSummary", { amount: f.autoDailyLimitEtb })}</Alert>
      )}
      {canEdit && (
        <Button onClick={() => save.mutate()} loading={save.isPending} disabled={invalid}>
          {t("common.save")}
        </Button>
      )}
    </Card>
  );
}

/**
 * Crisis lines (SAF-10): switching off is the usual way to hide one, deleting asks first, and the last active
 * line can be neither (the API refuses it too), so the website always has a number to show.
 */
function CrisisLines() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["admin-crisis"],
    queryFn: () => api.get<CrisisLine[]>("/admin/crisis-lines"),
  });
  const [edit, setEdit] = React.useState<Partial<CrisisLine> | null>(null);
  const [asking, setAsking] = React.useState<{ line: CrisisLine; kind: "off" | "delete" } | null>(null);
  const bodyOf = (l: Partial<CrisisLine>) => ({
    name: l.name,
    phone: l.phone,
    description: l.description || null,
    available: l.available || null,
    sortOrder: l.sortOrder ?? 0,
    isActive: l.isActive ?? true,
  });
  const done = () => {
    setEdit(null);
    setAsking(null);
    toast({ title: t("common.saved"), tone: "success" });
    void qc.invalidateQueries({ queryKey: ["admin-crisis"] });
  };
  const save = useMutation({
    mutationFn: (l: Partial<CrisisLine>) =>
      l.id ? api.put(`/admin/crisis-lines/${l.id}`, bodyOf(l)) : api.post("/admin/crisis-lines", bodyOf(l)),
    onSuccess: done,
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/crisis-lines/${id}`),
    onSuccess: done,
  });
  const activeCount = q.data?.filter((l) => l.isActive).length ?? 0;
  const isLast = (l: CrisisLine) => l.isActive && activeCount <= 1;
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-navy">{t("admin.crisisLines")}</h2>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            save.reset();
            setEdit({ isActive: true, sortOrder: (q.data?.length ?? 0) + 1 });
          }}
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t("admin.addLine")}
        </Button>
      </div>
      <Query q={q} headingLevel={3}>
        {(lines) => (
          <>
            <ul className="mt-3 divide-y divide-line">
              {lines.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <button
                    type="button"
                    className="min-h-touch text-left"
                    onClick={() => {
                      save.reset();
                      setEdit(l);
                    }}
                  >
                    <span className="font-medium text-navy">{l.name}</span> ·{" "}
                    <span className="font-mono">{l.phone}</span>
                    {!l.isActive && (
                      <span className="ml-2 text-xs text-ink-muted">({t("admin.lineOff")})</span>
                    )}
                    {l.description && <span className="block text-sm text-ink-muted">{l.description}</span>}
                  </button>
                  <span className="flex gap-1">
                    {l.isActive ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isLast(l)}
                        onClick={() => setAsking({ line: l, kind: "off" })}
                      >
                        {t("admin.switchOff")}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={save.isPending && save.variables?.id === l.id}
                        onClick={() => save.mutate({ ...l, isActive: true })}
                      >
                        {t("admin.switchOn")}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={isLast(l)}
                      aria-label={`${t("admin.delete")}: ${l.name}`}
                      onClick={() => setAsking({ line: l, kind: "delete" })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
            {activeCount <= 1 && <p className="mt-2 text-sm text-ink-muted">{t("admin.lastLineNote")}</p>}
          </>
        )}
      </Query>
      <ConfirmDialog
        open={!!asking}
        onOpenChange={(o) => {
          if (!o) {
            setAsking(null);
            save.reset();
            del.reset();
          }
        }}
        title={
          asking?.kind === "off"
            ? t("admin.crisisOffTitle", { name: asking.line.name })
            : t("admin.crisisDeleteTitle", { name: asking?.line.name ?? "" })
        }
        description={asking?.kind === "off" ? t("admin.crisisOffBody") : t("admin.crisisDeleteBody")}
        confirmLabel={asking?.kind === "off" ? t("admin.switchOff") : t("admin.delete")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={save.isPending || del.isPending}
        error={save.isError ? errMsg(save.error) : del.isError ? errMsg(del.error) : null}
        onConfirm={() => {
          if (!asking) return;
          if (asking.kind === "off") save.mutate({ ...asking.line, isActive: false });
          else del.mutate(asking.line.id);
        }}
      />
      <Dialog
        open={!!edit}
        onOpenChange={(o) => !o && setEdit(null)}
        title={t("admin.crisisLines")}
        closeLabel={t("common.close")}
      >
        {edit && (
          <div className="space-y-3">
            {save.isError && <Alert tone="danger">{errMsg(save.error)}</Alert>}
            <Field label={t("admin.name")}>
              <Input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label={t("admin.phone")}>
              <Input value={edit.phone ?? ""} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </Field>
            <Field label={t("admin.description")}>
              <Input
                value={edit.description ?? ""}
                onChange={(e) => setEdit({ ...edit, description: e.target.value })}
              />
            </Field>
            <Field label={t("admin.available")}>
              <Input
                value={edit.available ?? ""}
                onChange={(e) => setEdit({ ...edit, available: e.target.value })}
              />
            </Field>
            <Switch
              checked={edit.isActive ?? true}
              onCheckedChange={(v) => setEdit({ ...edit, isActive: v })}
              label={t("admin.active")}
            />
            <Button
              block
              onClick={() => save.mutate(edit)}
              loading={save.isPending}
              disabled={(edit.name?.trim().length ?? 0) < 2 || (edit.phone?.trim().length ?? 0) < 3}
            >
              {t("common.save")}
            </Button>
          </div>
        )}
      </Dialog>
    </Card>
  );
}

function Agents() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["admin-agents"],
    queryFn: () =>
      api.get<
        { id: string; displayName: string; email: string; languages: string[]; twoFactorEnabled: boolean }[]
      >("/admin/agents"),
  });
  const [open, setOpen] = React.useState(false);
  const [f, setF] = React.useState({ displayName: "", email: "", tempPassword: "" });
  const add = useMutation({
    mutationFn: () => api.post("/admin/agents", f),
    onSuccess: () => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["admin-agents"] });
    },
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-navy">{t("admin.agents")}</h2>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("admin.addAgent")}
        </Button>
      </div>
      <Query q={q} headingLevel={3}>
        {(agents) => (
          <ul className="mt-3 divide-y divide-line text-sm">
            {agents.map((a) => (
              <li key={a.id} className="py-2">
                <span className="font-medium text-navy">{a.displayName}</span> · {a.email} ·{" "}
                {a.languages.join(", ")} {a.twoFactorEnabled ? "· 2FA ✓" : ""}
              </li>
            ))}
          </ul>
        )}
      </Query>
      <Dialog open={open} onOpenChange={setOpen} title={t("admin.addAgent")} closeLabel={t("common.close")}>
        <div className="space-y-3">
          <Field label={t("admin.name")}>
            <Input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} />
          </Field>
          <Field label={t("auth.email")}>
            <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label={t("admin.tempPassword")} hint={t("admin.tempPasswordHint")}>
            <Input value={f.tempPassword} onChange={(e) => setF({ ...f, tempPassword: e.target.value })} />
          </Field>
          <Button block onClick={() => add.mutate()} loading={add.isPending}>
            {t("common.save")}
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}

export function AuditPage() {
  const { t } = useTranslation();
  const [action, setAction] = React.useState("");
  const [applied, setApplied] = React.useState("");
  const [page, setPage] = React.useState(1);
  const q = useQuery({
    queryKey: ["admin-audit", applied, page],
    queryFn: () =>
      api.get<{
        items: {
          id: string;
          action: string;
          entityType: string;
          entityId: string | null;
          ip: string | null;
          createdAt: string;
          actorEmail: string | null;
          actorRole: string | null;
        }[];
        total: number;
      }>("/admin/audit", { action: applied || undefined, page, pageSize: 50 }),
  });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-navy">{t("admin.audit")}</h1>
      <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), setPage(1), setApplied(action))}>
        <Input
          className="max-w-xs"
          placeholder={t("admin.action")}
          aria-label={t("admin.action")}
          value={action}
          onChange={(e) => setAction(e.target.value)}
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
        pageSize={50}
        onPage={setPage}
        columns={[
          { key: "when", header: t("admin.date"), render: (r) => fmtDate(r.createdAt) },
          {
            key: "who",
            header: t("admin.actor"),
            render: (r) => (r.actorEmail ? `${r.actorEmail} (${r.actorRole})` : (r.actorRole ?? "system")),
          },
          {
            key: "action",
            header: t("admin.action"),
            render: (r) => <code className="text-xs">{r.action}</code>,
          },
          {
            key: "what",
            header: t("admin.entity"),
            render: (r) => `${r.entityType}${r.entityId ? ` · ${r.entityId.slice(0, 8)}` : ""}`,
          },
          { key: "ip", header: "IP", render: (r) => r.ip ?? "—" },
        ]}
      />
    </div>
  );
}
