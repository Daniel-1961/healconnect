// Settings (commission, call center number, cancellation policy, crisis lines, support agents) and audit log.
import { Button, Card, Dialog, Field, Input, Switch, useToast } from "@healconnect/ui";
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

export function SettingsPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["admin-settings"], queryFn: () => api.get<Settings>("/admin/settings") });
  const [s, setS] = React.useState<Settings | null>(null);
  React.useEffect(() => {
    if (q.data) setS(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put("/admin/settings", s),
    onSuccess: () => toast({ title: t("common.saved"), tone: "success" }),
    onError: (e) => toast({ title: errMsg(e), tone: "error" }),
  });
  const canEdit = user?.role === "SUPER_ADMIN";
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy">{t("admin.settings")}</h1>
      {!s && <Query q={q}>{() => null}</Query>}
      {s && (
        <Card className="grid gap-4 sm:grid-cols-2">
          <Field label={t("admin.commission")}>
            <Input
              type="number"
              min={0}
              max={50}
              disabled={!canEdit}
              value={s.commissionPercent}
              onChange={(e) => setS({ ...s, commissionPercent: Number(e.target.value) })}
            />
          </Field>
          <Field label={t("admin.callCenterNumber")}>
            <Input
              disabled={!canEdit}
              value={s.callCenterNumber}
              onChange={(e) => setS({ ...s, callCenterNumber: e.target.value })}
            />
          </Field>
          <Field label={t("admin.fullRefundHours")}>
            <Input
              type="number"
              disabled={!canEdit}
              value={s.cancellationPolicy.fullRefundHours}
              onChange={(e) =>
                setS({
                  ...s,
                  cancellationPolicy: { ...s.cancellationPolicy, fullRefundHours: Number(e.target.value) },
                })
              }
            />
          </Field>
          <Field label={t("admin.halfRefundHours")}>
            <Input
              type="number"
              disabled={!canEdit}
              value={s.cancellationPolicy.halfRefundHours}
              onChange={(e) =>
                setS({
                  ...s,
                  cancellationPolicy: { ...s.cancellationPolicy, halfRefundHours: Number(e.target.value) },
                })
              }
            />
          </Field>
          <Field label={t("admin.maxReschedules")}>
            <Input
              type="number"
              disabled={!canEdit}
              value={s.cancellationPolicy.maxReschedules}
              onChange={(e) =>
                setS({
                  ...s,
                  cancellationPolicy: { ...s.cancellationPolicy, maxReschedules: Number(e.target.value) },
                })
              }
            />
          </Field>
          {canEdit && (
            <div className="flex items-end">
              <Button onClick={() => save.mutate()} loading={save.isPending}>
                {t("common.save")}
              </Button>
            </div>
          )}
        </Card>
      )}
      <CrisisLines />
      <Agents />
    </div>
  );
}

function CrisisLines() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-crisis"],
    queryFn: () => api.get<CrisisLine[]>("/admin/crisis-lines"),
  });
  const [edit, setEdit] = React.useState<Partial<CrisisLine> | null>(null);
  const save = useMutation({
    mutationFn: (l: Partial<CrisisLine>) => {
      const body = {
        name: l.name,
        phone: l.phone,
        description: l.description || null,
        available: l.available || null,
        sortOrder: l.sortOrder ?? 0,
        isActive: l.isActive ?? true,
      };
      return l.id ? api.put(`/admin/crisis-lines/${l.id}`, body) : api.post("/admin/crisis-lines", body);
    },
    onSuccess: () => {
      setEdit(null);
      void qc.invalidateQueries({ queryKey: ["admin-crisis"] });
    },
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete(`/admin/crisis-lines/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-crisis"] }),
  });
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-navy">{t("admin.crisisLines")}</h2>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setEdit({ isActive: true, sortOrder: (q.data?.length ?? 0) + 1 })}
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t("admin.addLine")}
        </Button>
      </div>
      <Query q={q} headingLevel={3}>
        {(lines) => (
          <ul className="mt-3 divide-y divide-line">
            {lines.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                <button type="button" className="text-left" onClick={() => setEdit(l)}>
                  <span className="font-medium text-navy">{l.name}</span> ·{" "}
                  <span className="font-mono">{l.phone}</span>
                  {!l.isActive && <span className="ml-2 text-xs text-ink-muted">(off)</span>}
                  {l.description && <span className="block text-sm text-ink-muted">{l.description}</span>}
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("common.remove")}
                  onClick={() => del.mutate(l.id)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Query>
      <Dialog
        open={!!edit}
        onOpenChange={(o) => !o && setEdit(null)}
        title={t("admin.crisisLines")}
        closeLabel={t("common.close")}
      >
        {edit && (
          <div className="space-y-3">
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
              disabled={!edit.name || !edit.phone}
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
