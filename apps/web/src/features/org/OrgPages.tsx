// The /org pages for the owner and managers: overview, members (professionals) and managers.
import type { OrgManagerInviteDto, OrgMemberDto, OrgStaffDto } from "@healconnect/shared";
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  EmptyState,
  Field,
  Input,
  Skeleton,
  StatusBadge,
  useToast,
} from "@healconnect/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  KeyRound,
  Mail,
  ReceiptText,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api, assetUrl } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useAuth } from "../auth/auth-context";
import { type TotpSecret, TwoFactorSetupForm } from "../auth/TwoFactorSetup";
import { ProHeaderBar, ProPanel } from "../pro/ProLayout";
import { orgKeys, useOrgManagers, useOrgMembers } from "./api";
import { useOrgContext } from "./OrgLayout";

// ---------- Overview ----------

export function OrgOverviewPage() {
  const { t } = useTranslation();
  const area = useOrgContext();
  const f = useFormat();
  useSeo(area.organization.name);
  const c = area.counts;
  return (
    <div className="space-y-6">
      <ProHeaderBar
        title={area.organization.name}
        description={t(`orgArea.role.${area.role}`)}
        actions={<StatusBadge family="professional" status={area.organization.status} t={t} />}
      />
      {!area.twoFactorEnabled && <TwoStepPanel />}
      <div className="grid gap-4 md:grid-cols-2">
        <ProPanel title={t("orgArea.members")} icon={Users}>
          <p className="text-3xl font-bold text-navy">{c.activeMembers}</p>
          <p className="text-sm text-ink-muted">
            {t("orgArea.membersSummary", { active: c.activeMembers, invited: c.invitedMembers })}
          </p>
          <Button asChild variant="secondary" size="sm" className="mt-4 rounded-full">
            <Link to="/org/members">{t("orgArea.manageMembers")}</Link>
          </Button>
        </ProPanel>
        <ProPanel title={t("orgArea.managers")} icon={ShieldCheck}>
          <p className="text-3xl font-bold text-navy">{c.managers}</p>
          <p className="text-sm text-ink-muted">
            {t("orgArea.managersSummary", { managers: c.managers, invited: c.openManagerInvites })}
          </p>
          <Button asChild variant="secondary" size="sm" className="mt-4 rounded-full">
            <Link to="/org/managers">{t("orgArea.manageManagers")}</Link>
          </Button>
        </ProPanel>
      </div>
      {area.role === "OWNER" && (
        <ProPanel title={t("orgSub.title")} icon={ReceiptText}>
          <p className="font-semibold text-navy">{t(`orgSub.state.${area.subscription.state}_title`)}</p>
          {area.subscription.paidUntil && (
            <p className="text-sm text-ink-muted">
              {t("orgSub.paidUntilShort", { date: f.date(area.subscription.paidUntil) })}
            </p>
          )}
          <Button asChild variant="secondary" size="sm" className="mt-4 rounded-full">
            <Link to="/org/subscription">{t("orgSub.open")}</Link>
          </Button>
        </ProPanel>
      )}
      <ProPanel title={t("orgArea.nextTitle")} icon={CalendarClock}>
        <p className="text-sm text-ink-muted">{t("orgArea.nextBody")}</p>
      </ProPanel>
    </div>
  );
}

/** The owner turns on two-step login here; it will be needed before the organization takes bookings. */
function TwoStepPanel() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const { refreshMe } = useAuth();
  const [open, setOpen] = React.useState(false);
  const start = React.useCallback(() => api.post<TotpSecret>("/me/2fa/setup"), []);
  const enable = React.useCallback(
    async (code: string) => {
      await api.post("/me/2fa/enable", { totp: code });
      setOpen(false);
      await Promise.all([qc.invalidateQueries({ queryKey: orgKeys.area }), refreshMe()]);
      toast({ title: t("twoStep.done"), tone: "success" });
    },
    [qc, refreshMe, t, toast],
  );
  return (
    <ProPanel title={t("twoStep.panelTitle")} icon={KeyRound}>
      <p className="text-sm text-ink-muted">{t("twoStep.panelBody")}</p>
      <Button className="mt-4 rounded-full" onClick={() => setOpen(true)}>
        {t("twoStep.turnOn")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("twoStep.setupTitle")}
        description={t("twoStep.setupBody")}
        closeLabel={t("common.close")}
      >
        {open && <TwoFactorSetupForm start={start} enable={enable} />}
      </Dialog>
    </ProPanel>
  );
}

// ---------- Members ----------

const MEMBER_TONE = {
  ACTIVE: "success",
  INVITED: "teal",
  DECLINED: "neutral",
  LEFT: "neutral",
  REMOVED: "neutral",
} as const;

export function OrgMembersPage() {
  const { t } = useTranslation();
  useSeo(t("orgArea.members"));
  const q = useOrgMembers();
  const area = useOrgContext();
  const { user } = useAuth();
  const canInvite = area.organization.status === "APPROVED";
  const rows = q.data ?? [];
  const active = rows.filter((m) => m.status === "ACTIVE");
  const invited = rows.filter((m) => m.status === "INVITED");
  const past = rows.filter((m) => m.status !== "ACTIVE" && m.status !== "INVITED");
  const ownerIsMember = rows.some((m) => m.isOwner && (m.status === "ACTIVE" || m.status === "INVITED"));
  const mySlug = area.role === "OWNER" ? user?.professional?.slug : undefined;

  return (
    <div className="space-y-6">
      <ProHeaderBar title={t("orgArea.members")} description={t("orgArea.membersBody")} />
      {canInvite && <InviteMember ownSlug={!ownerIsMember ? mySlug : undefined} />}
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.isError ? (
        <LoadError onRetry={q.refetch} />
      ) : (
        <>
          <ProPanel title={t("orgArea.activeMembers")} icon={Users} bodyClassName="p-0">
            {active.length === 0 ? (
              <EmptyState
                icon={Users}
                title={t("orgArea.noMembers")}
                description={t("orgArea.noMembersBody")}
                className="py-10"
              />
            ) : (
              <MemberList rows={active} />
            )}
          </ProPanel>
          {invited.length > 0 && (
            <ProPanel title={t("orgArea.waitingMembers")} icon={Mail} bodyClassName="p-0">
              <MemberList rows={invited} />
            </ProPanel>
          )}
          {past.length > 0 && (
            <ProPanel title={t("orgArea.pastMembers")} bodyClassName="p-0">
              <MemberList rows={past} />
            </ProPanel>
          )}
        </>
      )}
    </div>
  );
}

function InviteMember({ ownSlug }: { ownSlug?: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [who, setWho] = React.useState("");
  const invite = useMutation({
    mutationFn: (value: string) => api.post<OrgMemberDto>("/org/members", { who: value }),
    onSuccess: async (m) => {
      setWho("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: orgKeys.members }),
        qc.invalidateQueries({ queryKey: orgKeys.area }),
      ]);
      toast({
        title: m.status === "ACTIVE" ? t("orgArea.addedSelf") : t("orgArea.invited", { name: m.fullName }),
        tone: "success",
      });
    },
  });
  return (
    <ProPanel title={t("orgArea.inviteMember")} icon={UserPlus}>
      <form
        className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (who.trim().length >= 3) invite.mutate(who.trim());
        }}
      >
        <Field
          label={t("orgArea.whoLabel")}
          hint={t("orgArea.whoHint")}
          error={invite.isError ? apiErrorMessage(t, invite.error) : undefined}
        >
          <Input
            value={who}
            maxLength={300}
            autoComplete="off"
            onChange={(e) => {
              setWho(e.target.value);
              if (invite.isError) invite.reset();
            }}
          />
        </Field>
        <Button
          type="submit"
          className="rounded-full sm:mt-7"
          loading={invite.isPending}
          disabled={who.trim().length < 3}
        >
          {t("orgArea.sendInvite")}
        </Button>
      </form>
      {ownSlug && (
        <div className="mt-4 border-t border-line pt-4 text-sm">
          <p className="text-ink-muted">{t("orgArea.addSelfHint")}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-2 rounded-full"
            loading={invite.isPending}
            onClick={() => invite.mutate(ownSlug)}
          >
            {t("orgArea.addSelf")}
          </Button>
        </div>
      )}
    </ProPanel>
  );
}

function MemberList({ rows }: { rows: OrgMemberDto[] }) {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = React.useState<OrgMemberDto | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/org/members/${id}`),
    onSuccess: async () => {
      const was = target;
      setTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: orgKeys.members }),
        qc.invalidateQueries({ queryKey: orgKeys.area }),
      ]);
      toast({
        title: was?.status === "INVITED" ? t("orgArea.inviteCancelled") : t("orgArea.memberRemoved"),
        tone: "success",
      });
    },
  });
  const name = (m: OrgMemberDto) => (m.title ? `${m.title} ${m.fullName}` : m.fullName);
  const when = (m: OrgMemberDto) =>
    m.status === "INVITED"
      ? t("orgArea.invitedOn", { date: f.date(m.invitedAt) })
      : m.status === "ACTIVE"
        ? t("orgArea.memberSince", { date: f.date(m.respondedAt ?? m.invitedAt) })
        : m.endedAt || m.respondedAt
          ? t("orgArea.endedOn", { date: f.date((m.endedAt ?? m.respondedAt)!) })
          : "";
  return (
    <>
      <ul className="divide-y divide-line">
        {rows.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <span className="flex min-w-0 items-center gap-3">
              <Avatar name={m.fullName} src={assetUrl(m.photoUrl)} size={40} className="shrink-0" />
              <span className="min-w-0">
                <Link
                  to={`/professionals/${m.slug}`}
                  className="block truncate text-sm font-semibold text-navy hover:underline"
                >
                  {name(m)}
                  {m.isOwner && (
                    <span className="ms-1.5 font-normal text-ink-muted">({t("orgArea.role.OWNER")})</span>
                  )}
                </Link>
                <span className="block text-xs text-ink-muted">
                  {t(`types.${m.type}`)} · {when(m)}
                </span>
              </span>
            </span>
            <span className="flex items-center gap-2">
              <Badge tone={MEMBER_TONE[m.status]}>{t(`orgArea.memberStatus.${m.status}`)}</Badge>
              {(m.status === "ACTIVE" || m.status === "INVITED") && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={
                    m.status === "INVITED"
                      ? t("orgArea.cancelInviteFor", { name: m.fullName })
                      : t("orgArea.removeMemberNamed", { name: m.fullName })
                  }
                  onClick={() => setTarget(m)}
                >
                  {m.status === "INVITED" ? (
                    <X className="h-4 w-4" aria-hidden />
                  ) : (
                    <Trash2 className="h-4 w-4" aria-hidden />
                  )}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => {
          if (!o) {
            setTarget(null);
            remove.reset();
          }
        }}
        title={
          target?.status === "INVITED"
            ? t("orgArea.cancelInviteTitle", { name: target.fullName })
            : t("orgArea.removeMemberTitle", { name: target?.fullName ?? "" })
        }
        description={
          target?.status === "INVITED" ? t("orgArea.cancelInviteBody") : t("orgArea.removeMemberBody")
        }
        confirmLabel={target?.status === "INVITED" ? t("orgArea.cancelInvite") : t("common.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={remove.isPending}
        error={remove.isError ? apiErrorMessage(t, remove.error) : null}
        onConfirm={() => target && remove.mutate(target.id)}
      />
    </>
  );
}

// ---------- Managers ----------

export function OrgManagersPage() {
  const { t } = useTranslation();
  useSeo(t("orgArea.managers"));
  const area = useOrgContext();
  const q = useOrgManagers();
  const owner = area.role === "OWNER";
  return (
    <div className="space-y-6">
      <ProHeaderBar
        title={t("orgArea.managers")}
        description={owner ? t("orgArea.managersBody") : t("orgArea.managersBodyManager")}
      />
      {owner && area.organization.status === "APPROVED" && <InviteManager />}
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.isError ? (
        <LoadError onRetry={q.refetch} />
      ) : (
        <>
          <ProPanel title={t("orgArea.team")} icon={ShieldCheck} bodyClassName="p-0">
            <StaffList rows={q.data!.staff} canRemove={owner} />
          </ProPanel>
          {q.data!.invites.length > 0 && (
            <ProPanel title={t("orgArea.openInvites")} icon={Mail} bodyClassName="p-0">
              <InviteList rows={q.data!.invites} canChange={owner} />
            </ProPanel>
          )}
        </>
      )}
    </div>
  );
}

function InviteManager() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  const invite = useMutation({
    mutationFn: (body: { name: string; email: string }) => api.post("/org/managers/invites", body),
    onSuccess: async (_r, body) => {
      setName("");
      setEmail("");
      setTouched(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: orgKeys.managers }),
        qc.invalidateQueries({ queryKey: orgKeys.area }),
      ]);
      toast({ title: t("orgArea.managerInvited", { email: body.email }), tone: "success" });
    },
  });
  const nameError = touched && name.trim().length < 2 ? t("validation.required") : undefined;
  const emailError = touched && !/^\S+@\S+\.\S+$/.test(email.trim()) ? t("validation.email") : undefined;
  return (
    <ProPanel title={t("orgArea.inviteManager")} icon={UserPlus}>
      <p className="mb-4 text-sm text-ink-muted">{t("orgArea.inviteManagerHint")}</p>
      <form
        className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-start"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (name.trim().length >= 2 && /^\S+@\S+\.\S+$/.test(email.trim()))
            invite.mutate({ name: name.trim(), email: email.trim() });
        }}
      >
        <Field label={t("orgArea.managerName")} error={nameError}>
          <Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("auth.email")} error={emailError}>
          <Input
            type="email"
            autoComplete="off"
            value={email}
            maxLength={200}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Button type="submit" className="rounded-full md:mt-7" loading={invite.isPending}>
          {t("orgArea.sendInvite")}
        </Button>
      </form>
      {invite.isError && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {apiErrorMessage(t, invite.error)}
        </p>
      )}
    </ProPanel>
  );
}

function StaffList({ rows, canRemove }: { rows: OrgStaffDto[]; canRemove: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = React.useState<OrgStaffDto | null>(null);
  const remove = useMutation({
    mutationFn: (userId: string) => api.delete(`/org/managers/${userId}`),
    onSuccess: async () => {
      setTarget(null);
      await Promise.all([
        qc.invalidateQueries({ queryKey: orgKeys.managers }),
        qc.invalidateQueries({ queryKey: orgKeys.area }),
      ]);
      toast({ title: t("orgArea.managerRemoved"), tone: "success" });
    },
  });
  return (
    <>
      <ul className="divide-y divide-line">
        {rows.map((s) => (
          <li key={s.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-navy">{s.name}</span>
              <span className="block truncate text-xs text-ink-muted">
                {t(`orgArea.role.${s.role}`)}
                {s.email ? ` · ${s.email}` : ""}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <Badge tone={s.twoFactorEnabled ? "success" : "warning"}>
                {s.twoFactorEnabled ? t("orgArea.twoStepOn") : t("orgArea.twoStepOff")}
              </Badge>
              {canRemove && s.role === "MANAGER" && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t("orgArea.removeManagerNamed", { name: s.name })}
                  onClick={() => setTarget(s)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => {
          if (!o) {
            setTarget(null);
            remove.reset();
          }
        }}
        title={t("orgArea.removeManagerTitle", { name: target?.name ?? "" })}
        description={t("orgArea.removeManagerBody")}
        confirmLabel={t("common.remove")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        tone="danger"
        loading={remove.isPending}
        error={remove.isError ? apiErrorMessage(t, remove.error) : null}
        onConfirm={() => target && remove.mutate(target.userId)}
      />
    </>
  );
}

function InviteList({ rows, canChange }: { rows: OrgManagerInviteDto[]; canChange: boolean }) {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: orgKeys.managers }),
      qc.invalidateQueries({ queryKey: orgKeys.area }),
    ]);
  const cancel = useMutation({
    mutationFn: (id: string) => api.delete(`/org/managers/invites/${id}`),
    onSuccess: async () => {
      await refresh();
      toast({ title: t("orgArea.inviteCancelled"), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  const resend = useMutation({
    mutationFn: (i: OrgManagerInviteDto) =>
      api.post("/org/managers/invites", { name: i.name, email: i.email }),
    onSuccess: async (_r, i) => {
      await refresh();
      toast({ title: t("orgArea.managerInvited", { email: i.email }), tone: "success" });
    },
    onError: (e) => toast({ title: apiErrorMessage(t, e), tone: "error" }),
  });
  return (
    <ul className="divide-y divide-line">
      {rows.map((i) => (
        <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-navy">{i.name}</span>
            <span className="block truncate text-xs text-ink-muted">
              {i.email} ·{" "}
              {i.expired
                ? t("orgArea.inviteExpired")
                : t("orgArea.inviteExpires", { date: f.date(i.expiresAt) })}
            </span>
          </span>
          {canChange && (
            <span className="flex items-center gap-1">
              <Button
                size="sm"
                variant="secondary"
                className="rounded-full"
                loading={resend.isPending && resend.variables?.id === i.id}
                onClick={() => resend.mutate(i)}
              >
                {t("orgArea.resend")}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("orgArea.cancelInviteFor", { name: i.name })}
                disabled={cancel.isPending}
                onClick={() => cancel.mutate(i.id)}
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
