// Account: clients have profile, family, notifications, privacy and data (Prompt 4, Prompt 10, Prompt 12).
// Professionals have sign-in, appearance and log out (SAF-05). Tabs stay in the page, so switching tabs never
// loses typing (WEB-19), and leaving with unsaved changes asks first.
import { type BookingDto, CITIES, FAMILY_RELATIONSHIPS } from "@healconnect/shared";
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LanguageSwitcher,
  PageHeader,
  Select,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  ThemeSwitcher,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, KeyRound, LogOut, Trash2, Users } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { useChangeLanguage } from "../../components/layout/AppLayout";
import { api } from "../../lib/api";
import { clientTimezone } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useUnsavedChanges } from "../../lib/useUnsavedChanges";
import { useAuth } from "../auth/auth-context";

type TabKey = "profile" | "family" | "notifications" | "privacy";

export default function AccountPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  useSeo(t("account.title"));
  const [dirty, setDirty] = React.useState<Record<TabKey, boolean>>({
    profile: false,
    family: false,
    notifications: false,
    privacy: false,
  });
  const anyDirty = Object.values(dirty).some(Boolean);
  const guard = useUnsavedChanges(anyDirty);
  const markDirty = React.useCallback(
    (k: TabKey) => (v: boolean) => setDirty((d) => (d[k] === v ? d : { ...d, [k]: v })),
    [],
  );

  if (user?.role === "PROFESSIONAL") return <ProAccount />;

  const tab = (k: TabKey, label: string) => (
    <TabsTrigger value={k} className="basis-[calc(50%-2px)] sm:basis-auto">
      {label}
      {dirty[k] && (
        <span
          className="ml-1.5 inline-block h-2 w-2 rounded-full bg-warning"
          aria-label={t("common.unsavedMark")}
        />
      )}
    </TabsTrigger>
  );
  return (
    <div className="hc-container-reading py-8">
      <PageHeader title={t("account.title")} />
      <Tabs defaultValue="profile">
        {/* Wraps onto two rows on phones: every tab, including Privacy (log out), stays visible */}
        <TabsList className="flex-wrap">
          {tab("profile", t("account.profile"))}
          {tab("family", t("account.family"))}
          {tab("notifications", t("account.notifications"))}
          {tab("privacy", t("account.privacy"))}
        </TabsList>
        <TabsContent value="profile" forceMount>
          <ProfileTab onDirty={markDirty("profile")} />
        </TabsContent>
        <TabsContent value="family" forceMount>
          <FamilyTab />
        </TabsContent>
        <TabsContent value="notifications" forceMount>
          <NotificationsTab onDirty={markDirty("notifications")} />
        </TabsContent>
        <TabsContent value="privacy" forceMount>
          <PrivacyTab />
        </TabsContent>
      </Tabs>
      {guard}
    </div>
  );
}

function ProfileTab({ onDirty }: { onDirty: (dirty: boolean) => void }) {
  const { t, i18n } = useTranslation();
  const { user, refreshMe } = useAuth();
  const toast = useToast();
  const c = user?.client;
  const initial = React.useMemo(
    () => ({
      nickname: c?.nickname ?? "",
      fullName: c?.fullName ?? "",
      isAnonymous: c?.isAnonymous ?? true,
      city: c?.city ?? "",
      shareRealNameByDefault: c?.shareRealNameByDefault ?? false,
    }),
    [c],
  );
  const [form, setForm] = React.useState(initial);
  React.useEffect(() => setForm(initial), [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  React.useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const save = useMutation({
    mutationFn: () =>
      api.put("/me/client", {
        ...form,
        fullName: form.fullName || null,
        city: form.city || null,
        language: i18n.language,
        timezone: clientTimezone(),
      }),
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
        <Input
          value={form.nickname}
          maxLength={40}
          onChange={(e) => setForm({ ...form, nickname: e.target.value })}
        />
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
      <Switch
        checked={form.isAnonymous}
        onCheckedChange={(v) => setForm({ ...form, isAnonymous: v })}
        label={t("auth.anonymous")}
        description={t("auth.anonymousHint")}
      />
      <Switch
        checked={form.shareRealNameByDefault}
        onCheckedChange={(v) => setForm({ ...form, shareRealNameByDefault: v })}
        label={t("account.shareName")}
      />
      <p className="text-sm text-ink-muted">
        {t("account.timezone")}: {c.timezone.replace(/_/g, " ")}
      </p>
      <Button
        onClick={() => save.mutate()}
        loading={save.isPending}
        disabled={!dirty || form.nickname.trim().length < 2}
      >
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

function FamilyTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["family"],
    queryFn: () => api.get<FamilyMember[]>("/me/family"),
  });
  const [editing, setEditing] = React.useState<Partial<FamilyMember> | null>(null);
  const [removing, setRemoving] = React.useState<FamilyMember | null>(null);
  const save = useMutation({
    mutationFn: (m: Partial<FamilyMember>) => {
      const body = { name: m.name, relationship: m.relationship, birthYear: m.birthYear || null };
      return m.id ? api.put(`/me/family/${m.id}`, body) : api.post("/me/family", body);
    },
    onSuccess: () => {
      setEditing(null);
      toast({ title: t("common.saved"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["family"] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/me/family/${id}`),
    onSuccess: () => {
      setRemoving(null);
      toast({ title: t("account.removedFamily"), tone: "success" });
      void qc.invalidateQueries({ queryKey: ["family"] });
    },
  });

  return (
    <Card>
      <p className="mb-4 text-ink-muted">{t("account.familyHint")}</p>
      {isLoading && <Skeleton className="h-16" />}
      {isError && (
        <ErrorState
          headingLevel={2}
          title={t("common.errorTitle")}
          description={t("common.errorBody")}
          retryLabel={t("common.retry")}
          onRetry={() => void refetch()}
        />
      )}
      {data && data.length === 0 && (
        <EmptyState headingLevel={2} icon={Users} title={t("account.familyEmpty")} />
      )}
      <ul className="divide-y divide-line">
        {data?.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-navy">{m.name}</p>
              <p className="text-sm text-ink-muted">
                {t(`account.relationships.${m.relationship}`)}
                {m.birthYear ? ` · ${m.birthYear}` : ""}
              </p>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button variant="ghost" size="sm" onClick={() => setEditing(m)}>
                {t("common.edit")}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setRemoving(m)}
                aria-label={`${t("common.remove")} ${m.name}`}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="mt-4" onClick={() => setEditing({ relationship: "PARENT" })}>
        {t("account.addFamily")}
      </Button>
      <Dialog
        open={!!editing}
        onOpenChange={(o) => {
          if (!o) {
            setEditing(null);
            save.reset();
          }
        }}
        title={editing?.id ? t("account.editFamily") : t("account.addFamily")}
        closeLabel={t("common.close")}
      >
        {editing && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(editing);
            }}
          >
            <Field label={t("account.name")}>
              <Input
                required
                minLength={2}
                maxLength={80}
                value={editing.name ?? ""}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </Field>
            <Field label={t("account.relationship")}>
              <Select
                value={editing.relationship}
                onChange={(e) => setEditing({ ...editing, relationship: e.target.value })}
              >
                {FAMILY_RELATIONSHIPS.map((r) => (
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
                onChange={(e) =>
                  setEditing({ ...editing, birthYear: e.target.value ? Number(e.target.value) : null })
                }
              />
            </Field>
            {save.isError && <Alert tone="danger">{apiErrorMessage(t, save.error)}</Alert>}
            <Button type="submit" block loading={save.isPending}>
              {t("common.save")}
            </Button>
          </form>
        )}
      </Dialog>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => {
          if (!o) {
            setRemoving(null);
            remove.reset();
          }
        }}
        title={t("account.removeFamilyTitle", { name: removing?.name ?? "" })}
        description={t("account.removeFamilyBody")}
        confirmLabel={t("common.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={remove.isPending}
        error={remove.isError ? apiErrorMessage(t, remove.error) : null}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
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

function NotificationsTab({ onDirty }: { onDirty: (dirty: boolean) => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["prefs"], queryFn: () => api.get<Prefs>("/me/notification-settings") });
  const [p, setP] = React.useState<Prefs | null>(null);
  React.useEffect(() => {
    if (q.data) setP(q.data);
  }, [q.data]);
  const dirty = !!p && !!q.data && JSON.stringify(p) !== JSON.stringify(q.data);
  React.useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const save = useMutation({
    mutationFn: (v: Prefs) => api.put("/me/notification-settings", v),
    onSuccess: (_d, v) => {
      qc.setQueryData(["prefs"], v);
      toast({ title: t("common.saved"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  if (q.isError)
    return (
      <Card>
        <ErrorState
          headingLevel={2}
          title={t("account.notificationsError")}
          description={t("common.errorBody")}
          retryLabel={t("common.retry")}
          onRetry={() => void q.refetch()}
        />
      </Card>
    );
  if (!p) return <Skeleton className="h-48" />;
  return (
    <Card className="space-y-2">
      <Switch
        checked={p.sms}
        onCheckedChange={(v) => setP({ ...p, sms: v })}
        label={t("account.notifySms")}
      />
      <Switch
        checked={p.email}
        onCheckedChange={(v) => setP({ ...p, email: v })}
        label={t("account.notifyEmail")}
      />
      <Switch
        checked={p.push}
        onCheckedChange={(v) => setP({ ...p, push: v })}
        label={t("account.notifyPush")}
      />
      <fieldset className="pt-3">
        <legend className="hc-label">{t("account.quietHours")}</legend>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("account.quietFrom")}>
            <Input
              type="time"
              value={p.quietStart ?? ""}
              onChange={(e) => setP({ ...p, quietStart: e.target.value || null })}
            />
          </Field>
          <Field label={t("account.quietTo")}>
            <Input
              type="time"
              value={p.quietEnd ?? ""}
              onChange={(e) => setP({ ...p, quietEnd: e.target.value || null })}
            />
          </Field>
        </div>
      </fieldset>
      <Button className="mt-3" onClick={() => save.mutate(p)} loading={save.isPending} disabled={!dirty}>
        {t("common.save")}
      </Button>
    </Card>
  );
}

function PrivacyTab() {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [confirm, setConfirm] = React.useState(false);
  const upcoming = useQuery({
    queryKey: ["bookings", "upcoming"],
    queryFn: () => api.get<BookingDto[]>("/bookings", { scope: "upcoming" }),
    enabled: confirm,
  });
  const paidUpcoming = (upcoming.data ?? []).filter(
    (b) => b.status === "CONFIRMED" || b.status === "PENDING_ACCEPT",
  );
  const del = useMutation({
    mutationFn: () => api.delete("/me"),
    onSuccess: async () => {
      await logout();
      navigate("/", { replace: true });
    },
  });
  // Through the API client, so an expired login is renewed and an error is never saved as the file (WEB-19)
  const exportData = useMutation({
    mutationFn: () => api.get<unknown>("/me/export"),
    onSuccess: (data) => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "healconnect-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: t("account.exportReady"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  return (
    <div className="space-y-4">
      <SignOutCard />
      <Card className="space-y-3">
        <Button variant="secondary" block onClick={() => exportData.mutate()} loading={exportData.isPending}>
          <Download className="h-4 w-4" aria-hidden />
          {t("account.exportData")}
        </Button>
        <Button
          variant="ghost"
          block
          className="text-danger hover:bg-danger-soft"
          onClick={() => setConfirm(true)}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
          {t("account.deleteAccount")}
        </Button>
      </Card>
      <ConfirmDialog
        open={confirm}
        onOpenChange={(o) => {
          setConfirm(o);
          if (!o) del.reset();
        }}
        title={t("account.deleteConfirmTitle")}
        description={t("account.deleteConfirmBody")}
        confirmLabel={t("account.deleteConfirmButton")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={del.isPending}
        error={del.isError ? apiErrorMessage(t, del.error) : null}
        onConfirm={() => del.mutate()}
      >
        {paidUpcoming.length > 0 && (
          <Alert tone="warning">
            <p>{t("account.deleteUpcoming", { count: paidUpcoming.length })}</p>
            <Link
              to="/bookings"
              className="mt-1 inline-flex min-h-touch items-center font-semibold text-teal-dark underline"
            >
              {t("account.goToBookings")}
            </Link>
          </Alert>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** Log out here, or everywhere (SAF-05). */
function SignOutCard() {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const done = () => {
    navigate("/", { replace: true });
    toast({ title: t("common.loggedOut"), tone: "success" });
  };
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold text-navy">{t("account.logoutTitle")}</h2>
      <p className="text-sm text-ink-muted">{t("account.logoutBody")}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button onClick={() => void logout().then(done)}>
          <LogOut className="h-4 w-4" aria-hidden />
          {t("nav.logout")}
        </Button>
        <Button variant="secondary" onClick={() => void logout(true).then(done)}>
          {t("account.logoutAll")}
        </Button>
      </div>
    </Card>
  );
}

/** Professionals: sign-in, language and theme, log out (SAF-05). */
function ProAccount() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const changeLanguage = useChangeLanguage();
  return (
    <div className="hc-container-reading space-y-4 py-8">
      <PageHeader
        title={t("account.proTitle")}
        description={user?.email ? t("account.signedInAs", { name: user.email }) : undefined}
      />
      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-navy">
          <KeyRound className="h-5 w-5 text-teal" aria-hidden />
          {t("account.proPasswordTitle")}
        </h2>
        <p className="text-sm text-ink-muted">{t("account.proPasswordBody")}</p>
        <Button asChild variant="secondary">
          <Link to="/forgot-password">{t("account.proPasswordAction")}</Link>
        </Button>
      </Card>
      <Card className="space-y-4">
        <h2 className="text-lg font-semibold text-navy">{t("account.appearance")}</h2>
        <div>
          <p className="hc-label">{t("nav.language")}</p>
          <LanguageSwitcher value={i18n.language} onChange={changeLanguage} label={t("nav.language")} />
        </div>
        <div>
          <p className="hc-label">{t("common.theme")}</p>
          <ThemeSwitcher
            label={t("common.theme")}
            labels={{
              light: t("common.themeLight"),
              dark: t("common.themeDark"),
              system: t("common.themeSystem"),
            }}
          />
        </div>
      </Card>
      <SignOutCard />
    </div>
  );
}
