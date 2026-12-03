// Client profile, family members, notifications, privacy and data (Prompt 4, Prompt 10 settings, Prompt 12 data export).
import { CITIES } from "@healconnect/shared";
import {
  Button,
  Card,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, LogOut, Trash2, Users } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { API_URL, api, tokenStore } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useAuth } from "../auth/auth-context";

export default function AccountPage() {
  const { t } = useTranslation();
  return (
    <div className="hc-container max-w-3xl py-8">
      <h1 className="mb-6 text-2xl font-bold text-navy">{t("account.title")}</h1>
      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">{t("account.profile")}</TabsTrigger>
          <TabsTrigger value="family">{t("account.family")}</TabsTrigger>
          <TabsTrigger value="notifications">{t("account.notifications")}</TabsTrigger>
          <TabsTrigger value="privacy">{t("account.privacy")}</TabsTrigger>
        </TabsList>
        <TabsContent value="profile">
          <ProfileTab />
        </TabsContent>
        <TabsContent value="family">
          <FamilyTab />
        </TabsContent>
        <TabsContent value="notifications">
          <NotificationsTab />
        </TabsContent>
        <TabsContent value="privacy">
          <PrivacyTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ProfileTab() {
  const { t, i18n } = useTranslation();
  const { user, refreshMe } = useAuth();
  const toast = useToast();
  const c = user?.client;
  const [form, setForm] = React.useState({
    nickname: c?.nickname ?? "",
    fullName: c?.fullName ?? "",
    isAnonymous: c?.isAnonymous ?? true,
    city: c?.city ?? "",
    shareRealNameByDefault: c?.shareRealNameByDefault ?? false,
  });
  const save = useMutation({
    mutationFn: () =>
      api.put("/me/client", { ...form, fullName: form.fullName || null, city: form.city || null, language: i18n.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    onSuccess: async () => {
      await refreshMe();
      toast({ title: t("common.saved"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  if (!c) return null;
  return (
    <Card className="space-y-5">
      <Field label={t("auth.nickname")} hint={t("auth.nicknameHint")}>
        <Input value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
      </Field>
      <Field label={t("auth.fullName")} hint={t("auth.fullNameHint")} optionalLabel={t("common.optional")}>
        <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
      </Field>
      <Field label={t("account.city")}>
        <Select value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>
          <option value="">—</option>
          {CITIES.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </Select>
      </Field>
      <Switch checked={form.isAnonymous} onCheckedChange={(v) => setForm({ ...form, isAnonymous: v })} label={t("auth.anonymous")} description={t("auth.anonymousHint")} />
      <Switch checked={form.shareRealNameByDefault} onCheckedChange={(v) => setForm({ ...form, shareRealNameByDefault: v })} label={t("account.shareName")} />
      <p className="text-sm text-ink-muted">
        {t("account.timezone")}: {c.timezone}
      </p>
      <Button onClick={() => save.mutate()} loading={save.isPending} disabled={form.nickname.trim().length < 2}>
        {t("common.save")}
      </Button>
    </Card>
  );
}

interface FamilyMember {
  id: string;
  name: string;
  relationship: string;
  birthYear: number | null;
}
const RELATIONSHIPS = ["CHILD", "PARENT", "SPOUSE", "SIBLING", "RELATIVE", "OTHER"] as const;

function FamilyTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["family"], queryFn: () => api.get<FamilyMember[]>("/me/family") });
  const [editing, setEditing] = React.useState<Partial<FamilyMember> | null>(null);
  const save = useMutation({
    mutationFn: (m: Partial<FamilyMember>) => {
      const body = { name: m.name, relationship: m.relationship, birthYear: m.birthYear || null };
      return m.id ? api.put(`/me/family/${m.id}`, body) : api.post("/me/family", body);
    },
    onSuccess: () => {
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ["family"] });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/me/family/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["family"] }),
  });

  return (
    <Card>
      <p className="mb-4 text-ink-muted">{t("account.familyHint")}</p>
      {isLoading && <Skeleton className="h-16" />}
      {isError && <ErrorState title={t("common.errorTitle")} retryLabel={t("common.retry")} onRetry={() => refetch()} />}
      {data && data.length === 0 && <EmptyState icon={Users} title={t("account.familyEmpty")} />}
      <ul className="divide-y divide-line">
        {data?.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-3">
            <div>
              <p className="font-medium text-navy">{m.name}</p>
              <p className="text-sm text-ink-muted">
                {t(`account.relationships.${m.relationship}`)}
                {m.birthYear ? ` · ${m.birthYear}` : ""}
              </p>
            </div>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={() => setEditing(m)}>
                {t("common.edit")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => remove.mutate(m.id)} aria-label={`${t("common.remove")} ${m.name}`}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="mt-4" onClick={() => setEditing({ relationship: "PARENT" })}>
        {t("account.addFamily")}
      </Button>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={t("account.addFamily")} closeLabel={t("common.close")}>
        {editing && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(editing);
            }}
          >
            <Field label={t("account.name")}>
              <Input required minLength={2} value={editing.name ?? ""} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <Field label={t("account.relationship")}>
              <Select value={editing.relationship} onChange={(e) => setEditing({ ...editing, relationship: e.target.value })}>
                {RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {t(`account.relationships.${r}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("account.birthYear")} optionalLabel={t("common.optional")}>
              <Input
                type="number"
                inputMode="numeric"
                min={1900}
                max={new Date().getFullYear()}
                value={editing.birthYear ?? ""}
                onChange={(e) => setEditing({ ...editing, birthYear: e.target.value ? Number(e.target.value) : null })}
              />
            </Field>
            <Button type="submit" block loading={save.isPending}>
              {t("common.save")}
            </Button>
          </form>
        )}
      </Dialog>
    </Card>
  );
}

interface Prefs {
  sms: boolean;
  email: boolean;
  push: boolean;
  quietStart: string | null;
  quietEnd: string | null;
}

function NotificationsTab() {
  const { t } = useTranslation();
  const toast = useToast();
  const { data } = useQuery({ queryKey: ["prefs"], queryFn: () => api.get<Prefs>("/me/notification-settings") });
  const [p, setP] = React.useState<Prefs | null>(null);
  React.useEffect(() => {
    if (data) setP(data);
  }, [data]);
  const save = useMutation({
    mutationFn: (v: Prefs) => api.put("/me/notification-settings", v),
    onSuccess: () => toast({ title: t("common.saved"), tone: "success" }),
  });
  if (!p) return <Skeleton className="h-48" />;
  return (
    <Card className="space-y-2">
      <Switch checked={p.sms} onCheckedChange={(v) => setP({ ...p, sms: v })} label={t("account.notifySms")} />
      <Switch checked={p.email} onCheckedChange={(v) => setP({ ...p, email: v })} label={t("account.notifyEmail")} />
      <Switch checked={p.push} onCheckedChange={(v) => setP({ ...p, push: v })} label={t("account.notifyPush")} />
      <fieldset className="pt-3">
        <legend className="hc-label">{t("account.quietHours")}</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("account.quietFrom")}>
            <Input type="time" value={p.quietStart ?? ""} onChange={(e) => setP({ ...p, quietStart: e.target.value || null })} />
          </Field>
          <Field label={t("account.quietTo")}>
            <Input type="time" value={p.quietEnd ?? ""} onChange={(e) => setP({ ...p, quietEnd: e.target.value || null })} />
          </Field>
        </div>
      </fieldset>
      <Button className="mt-3" onClick={() => save.mutate(p)} loading={save.isPending}>
        {t("common.save")}
      </Button>
    </Card>
  );
}

function PrivacyTab() {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [confirm, setConfirm] = React.useState(false);
  const del = useMutation({
    mutationFn: () => api.delete("/me"),
    onSuccess: async () => {
      await logout();
      navigate("/", { replace: true });
    },
  });
  const exportData = async () => {
    const res = await fetch(`${API_URL}/me/export`, { headers: { Authorization: `Bearer ${tokenStore.get()}` }, credentials: "include" });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "healconnect-my-data.json";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Card className="space-y-3">
      <Button variant="secondary" block onClick={exportData}>
        <Download className="h-4 w-4" aria-hidden />
        {t("account.exportData")}
      </Button>
      <Button variant="secondary" block onClick={() => logout(true).then(() => navigate("/login"))}>
        <LogOut className="h-4 w-4" aria-hidden />
        {t("account.logoutAll")}
      </Button>
      <Button variant="ghost" block className="text-danger hover:bg-danger-soft" onClick={() => setConfirm(true)}>
        <Trash2 className="h-4 w-4" aria-hidden />
        {t("account.deleteAccount")}
      </Button>
      <Dialog open={confirm} onOpenChange={setConfirm} title={t("account.deleteConfirmTitle")} description={t("account.deleteConfirmBody")} closeLabel={t("common.close")}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>
            {t("account.deleteConfirmButton")}
          </Button>
          <Button variant="secondary" onClick={() => setConfirm(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      </Dialog>
    </Card>
  );
}
