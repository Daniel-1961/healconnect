// Admin, support agent, facility, and sponsor login with mandatory two-factor (FR-08).
// First login walks through authenticator app setup (QR + copyable key); subsequent logins verify 6-digit TOTP.
import type { AuthResponse } from "@healconnect/shared";
import { Alert, Button, Field, Input, LanguageSwitcher, PasswordInput, useTheme } from "@healconnect/ui";
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  Headphones,
  Heart,
  HeartHandshake,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";
import QRCode from "qrcode";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { SESSION_ENDED_KEY, api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errMsg } from "../lib/errors";

type Step =
  | { kind: "password" }
  | { kind: "totp"; ticket: string }
  | { kind: "setup"; ticket: string; secret: string; qr: string };

export default function LoginPage() {
  const { t, i18n } = useTranslation();
  const { setSession } = useAuth();
  const { resolved, setPreference } = useTheme();
  const navigate = useNavigate();
  const [step, setStep] = React.useState<Step>({ kind: "password" });
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const [copied, setCopied] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);

  // Read once: shown after the sign-in ran out, not after signing out
  const [sessionEnded] = React.useState(() => {
    const ended = sessionStorage.getItem(SESSION_ENDED_KEY) === "1";
    sessionStorage.removeItem(SESSION_ENDED_KEY);
    return ended;
  });

  const run = async (fn: () => Promise<void>) => {
    setLoading(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const finish = (r: AuthResponse) => {
    if (!["ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT", "FACILITY_ADMIN", "SPONSOR"].includes(r.user.role)) {
      setError(t("auth.invalidCredentials"));
      return;
    }
    setSession(r);
    navigate(
      r.user.role === "SUPPORT_AGENT"
        ? "/support"
        : r.user.role === "FACILITY_ADMIN"
          ? "/facility"
          : r.user.role === "SPONSOR"
            ? "/sponsor"
            : "/",
      { replace: true },
    );
  };

  const backToPassword = () => {
    setStep({ kind: "password" });
    setCode("");
    setError(undefined);
  };

  const copySecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard permission denied */
    }
  };

  const isDark = resolved === "dark";
  const nextThemeLabel = isDark ? t("common.themeLight") : t("common.themeDark");
  const isTwoStep = step.kind !== "password";

  const portals = [
    { icon: ShieldCheck, label: t("admin.dashboard") },
    { icon: Headphones, label: t("admin.callCenter") },
    { icon: Building2, label: t("facility.myFacility") },
    { icon: HeartHandshake, label: t("sponsorAdmin.portal") },
  ];

  return (
    <div className="flex min-h-screen flex-col justify-between bg-page p-4 sm:p-8">
      {/* Top utility bar */}
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-control bg-teal">
            <Heart className="h-5 w-5 fill-on-teal text-on-teal" aria-hidden />
          </span>
          <div>
            <span className="text-base font-bold tracking-tight text-navy">{t("brand")}</span>
            <span className="ml-2 hidden rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink-muted sm:inline-block">
              {t("admin.title")}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <LanguageSwitcher
            compact
            value={i18n.language}
            onChange={(l) => void i18n.changeLanguage(l)}
            label={t("nav.language")}
          />
          <button
            type="button"
            onClick={() => setPreference(isDark ? "light" : "dark")}
            aria-label={`${t("common.theme")}: ${nextThemeLabel}`}
            title={`${t("common.theme")}: ${nextThemeLabel}`}
            aria-pressed={isDark}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-surface text-navy transition-colors hover:border-teal"
          >
            {isDark ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
          </button>
        </div>
      </header>

      {/* Center split-panel card */}
      <main className="mx-auto my-6 w-full max-w-4xl overflow-hidden border border-line bg-surface shadow-lift md:grid md:grid-cols-[310px_1fr]">
        {/* Dark slate-navy security & role panel */}
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-[#243E54] p-7 text-white dark:bg-[#162330] md:flex">
          <svg
            viewBox="0 0 320 480"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <polygon points="0,480 150,270 320,380 320,480" className="fill-teal/20" />
            <polygon points="0,480 100,360 240,440 320,400 320,480" className="fill-white/5" />
          </svg>

          <div className="relative space-y-6">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#7AD3C8]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                {t("auth.totpTitle")}
              </span>
              <h2 className="mt-4 text-xl font-bold leading-snug text-white">{t("admin.title")}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-white/75">{t("home.trust3Body")}</p>
            </div>

            <ul className="space-y-2.5 border-t border-white/15 pt-5 text-xs text-white/85">
              {portals.map((item) => (
                <li key={item.label} className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-white/10 text-[#7AD3C8]">
                    <item.icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="font-medium">{item.label}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* 2-step authentication indicator */}
          <ol className="relative space-y-2 border-t border-white/15 pt-4 text-xs">
            <li
              className={`flex items-center gap-2.5 ${!isTwoStep ? "font-bold text-white" : "text-white/70"}`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  !isTwoStep ? "bg-teal text-white" : "bg-teal/40 text-white"
                }`}
              >
                {isTwoStep ? <Check className="h-3 w-3" aria-hidden /> : "1"}
              </span>
              <span>{t("auth.loginTitle")}</span>
            </li>
            <li
              className={`flex items-center gap-2.5 ${isTwoStep ? "font-bold text-white" : "text-white/50"}`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  isTwoStep ? "bg-teal text-white" : "border border-white/25 text-white/60"
                }`}
              >
                2
              </span>
              <span>{step.kind === "setup" ? t("admin.setup2faTitle") : t("auth.totpTitle")}</span>
            </li>
          </ol>
        </aside>

        {/* Right authentication form area */}
        <div className="flex flex-col justify-center p-6 sm:p-10">
          {step.kind === "password" ? (
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-teal-dark md:hidden">
                {t("admin.title")}
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-navy md:mt-0">
                {t("auth.loginTitle")}
              </h1>

              {sessionEnded && (
                <Alert tone="info" className="mt-4 rounded-none border-l-4 border-l-teal">
                  {t("admin.sessionEnded")}
                </Alert>
              )}
              {error && (
                <Alert tone="danger" className="mt-4 rounded-none border-l-4 border-l-danger">
                  {error}
                </Alert>
              )}

              <form
                className="mt-6 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    const r = await api.post<
                      Partial<AuthResponse> & {
                        ticket?: string;
                        twoFactorRequired?: boolean;
                        twoFactorSetupRequired?: boolean;
                      }
                    >("/auth/login", { email, password });
                    if (r.twoFactorSetupRequired && r.ticket) {
                      const s = await api.post<{ secret: string; otpauthUrl: string }>("/auth/2fa/setup", {
                        ticket: r.ticket,
                      });
                      setStep({
                        kind: "setup",
                        ticket: r.ticket,
                        secret: s.secret,
                        qr: await QRCode.toDataURL(s.otpauthUrl, { margin: 1, width: 200 }),
                      });
                    } else if (r.twoFactorRequired && r.ticket) setStep({ kind: "totp", ticket: r.ticket });
                    else if (r.accessToken) finish(r as AuthResponse);
                  });
                }}
              >
                <Field label={t("auth.email")}>
                  <Input
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </Field>
                <Field label={t("auth.password")}>
                  <PasswordInput
                    autoComplete="current-password"
                    showLabel={t("auth.showPassword")}
                    hideLabel={t("auth.hidePassword")}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </Field>
                <Button type="submit" size="lg" block loading={loading} className="mt-2 rounded-full">
                  <Lock className="h-4 w-4" aria-hidden />
                  {t("auth.loginTitle")}
                </Button>
              </form>
            </div>
          ) : (
            <div>
              <button
                type="button"
                onClick={backToPassword}
                className="mb-4 inline-flex min-h-touch items-center gap-1.5 text-sm font-semibold text-teal-dark hover:underline"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                {t("common.back")}
              </button>

              {error && (
                <Alert tone="danger" className="mb-4 rounded-none border-l-4 border-l-danger">
                  {error}
                </Alert>
              )}

              <form
                className="space-y-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () =>
                    finish(
                      await api.post<AuthResponse>(
                        step.kind === "setup" ? "/auth/2fa/enable" : "/auth/2fa/verify",
                        { ticket: step.ticket, totp: code },
                      ),
                    ),
                  );
                }}
              >
                {step.kind === "setup" ? (
                  <>
                    <div>
                      <h1 className="text-2xl font-bold tracking-tight text-navy">
                        {t("admin.setup2faTitle")}
                      </h1>
                      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
                        {t("admin.setup2faBody")}
                      </p>
                    </div>

                    <div className="flex flex-col items-center gap-4 border border-line bg-page/45 p-4 sm:flex-row">
                      <div className="shrink-0 border border-line bg-white p-2">
                        <img src={step.qr} alt="" width={164} height={164} className="block" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                        <div className="flex items-center justify-center gap-2 sm:justify-between">
                          <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                            {t("admin.secretKey")}
                          </p>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t("admin.secretKey")}
                            onClick={() => void copySecret(step.secret)}
                            className="h-9 w-9 shrink-0 rounded-full"
                          >
                            {copied ? (
                              <Check className="h-4 w-4 text-teal" aria-hidden />
                            ) : (
                              <Copy className="h-4 w-4" aria-hidden />
                            )}
                          </Button>
                        </div>
                        <code className="block select-all break-all border border-line bg-surface px-3 py-2 font-mono text-xs font-semibold text-navy">
                          {step.secret}
                        </code>
                      </div>
                    </div>
                  </>
                ) : (
                  <div>
                    <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-sm bg-teal-soft text-teal-dark">
                      <KeyRound className="h-5 w-5" aria-hidden />
                    </span>
                    <h1 className="text-2xl font-bold tracking-tight text-navy">{t("auth.totpTitle")}</h1>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{t("auth.totpBody")}</p>
                  </div>
                )}

                <div className="border border-line border-t-2 border-t-teal bg-page/30 p-4">
                  <Field label={t("auth.otpLabel")}>
                    <Input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      placeholder="000000"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                      className="text-center font-mono text-lg font-bold tracking-[0.4em]"
                      autoFocus
                    />
                  </Field>
                </div>

                <Button
                  type="submit"
                  size="lg"
                  block
                  loading={loading}
                  disabled={code.length !== 6}
                  className="rounded-full"
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden />
                  {t("auth.verify")}
                </Button>
              </form>
            </div>
          )}
        </div>
      </main>

      {/* Footer note */}
      <footer className="mx-auto w-full max-w-4xl text-center text-xs text-ink-muted">
        {t("footer.rights", { year: new Date().getFullYear() })}
      </footer>
    </div>
  );
}
