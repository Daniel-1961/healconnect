// A manager's invitation link (/org/join?token=…): create the account, turn on two-step login, then sign in.
import { type AuthResponse, type OrgInviteInfoDto, passwordSchema } from "@healconnect/shared";
import { Alert, Button, EmptyState, Field, Input, PasswordInput, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { Building2, LinkIcon } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useSeo } from "../../lib/seo";
import { useAuth } from "../auth/auth-context";
import { type TotpSecret, TwoFactorSetupForm } from "../auth/TwoFactorSetup";

export default function OrgJoinPage() {
  const { t, i18n } = useTranslation();
  useSeo(t("orgJoin.title"));
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { user, logout, setSession } = useAuth();
  const navigate = useNavigate();
  const info = useQuery({
    queryKey: ["org-invite", token],
    queryFn: () => api.get<OrgInviteInfoDto>(`/org-invites/${encodeURIComponent(token)}`),
    enabled: !!token && !user,
    retry: false,
  });
  const [name, setName] = React.useState<string | null>(null);
  const [password, setPassword] = React.useState("");
  const [touched, setTouched] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);
  const [ticket, setTicket] = React.useState<string | null>(null);

  const start = React.useCallback(() => api.post<TotpSecret>("/auth/2fa/setup", { ticket }), [ticket]);
  const enable = React.useCallback(
    async (code: string) => {
      const r = await api.post<AuthResponse>("/auth/2fa/enable", { ticket, totp: code });
      setSession(r);
      navigate("/org", { replace: true });
    },
    [ticket, setSession, navigate],
  );

  const frame = (children: React.ReactNode, title = t("orgJoin.title"), subtitle?: string) => (
    <div className="hc-container flex justify-center py-12">
      <div className="w-full max-w-lg border border-line border-t-4 border-t-teal bg-surface p-6 shadow-soft sm:p-8">
        <h1 className="text-2xl font-bold text-navy">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-ink-muted">{subtitle}</p>}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );

  if (user && !ticket)
    return frame(
      <>
        <Alert tone="info">{t("orgJoin.signedIn", { email: user.email ?? user.phone ?? "" })}</Alert>
        <Button className="mt-4 rounded-full" onClick={() => void logout()}>
          {t("orgJoin.logOutFirst")}
        </Button>
      </>,
    );
  if (!token || info.isError)
    return (
      <div className="hc-container max-w-xl py-16">
        <EmptyState
          headingLevel={1}
          icon={LinkIcon}
          title={t("orgJoin.invalidTitle")}
          description={t("orgJoin.invalidBody")}
          action={
            <Button asChild variant="secondary" className="rounded-full">
              <Link to="/">{t("common.goHome")}</Link>
            </Button>
          }
        />
      </div>
    );
  if (info.isLoading || !info.data) return frame(<Skeleton className="h-56" />);
  const invite = info.data;

  if (ticket)
    return frame(
      <TwoFactorSetupForm start={start} enable={enable} submitLabel={t("twoStep.turnOnAndLogin")} />,
      t("twoStep.setupTitle"),
      t("orgJoin.twoStepBody"),
    );

  const shownName = name ?? invite.name;
  const nameError = touched && shownName.trim().length < 2 ? t("validation.required") : undefined;
  const passwordOk = passwordSchema.safeParse(password).success;
  const passwordError = touched && !passwordOk ? t("validation.password") : undefined;

  return frame(
    <form
      className="space-y-4"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setTouched(true);
        if (shownName.trim().length < 2 || !passwordOk) return;
        setLoading(true);
        setError(undefined);
        try {
          const r = await api.post<{ ticket: string }>(`/org-invites/${encodeURIComponent(token)}/accept`, {
            name: shownName.trim(),
            password,
            language: (["en", "am", "om"] as const).find((l) => i18n.language.startsWith(l)),
          });
          setTicket(r.ticket);
        } catch (err) {
          setError(apiErrorMessage(t, err));
        } finally {
          setLoading(false);
        }
      }}
    >
      <div className="flex items-start gap-3 border border-line bg-page/45 p-4">
        <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-teal" aria-hidden />
        <p className="text-sm text-ink">{t("orgJoin.invitedBy", { name: invite.organizationName })}</p>
      </div>
      <Field label={t("auth.email")} hint={t("orgJoin.emailHint")}>
        <Input value={invite.email} readOnly autoComplete="username" />
      </Field>
      <Field label={t("orgJoin.yourName")} error={nameError}>
        <Input
          value={shownName}
          maxLength={80}
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label={t("orgJoin.password")} hint={t("orgJoin.passwordHint")} error={passwordError}>
        <PasswordInput
          value={password}
          autoComplete="new-password"
          showLabel={t("auth.showPassword")}
          hideLabel={t("auth.hidePassword")}
          onChange={(e) => setPassword(e.target.value)}
        />
      </Field>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" block loading={loading} className="rounded-full">
        {t("orgJoin.continue")}
      </Button>
      <p className="text-xs text-ink-muted">{t("orgJoin.twoStepNote")}</p>
    </form>,
    t("orgJoin.title"),
    t("orgJoin.subtitle"),
  );
}
