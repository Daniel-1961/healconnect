// Admin / support agent login with mandatory two-factor (FR-08). First login sets up the authenticator app.
import type { AuthResponse } from "@healconnect/shared";
import { Alert, Button, Card, Field, Input } from "@healconnect/ui";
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
  const { t } = useTranslation();
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = React.useState<Step>({ kind: "password" });
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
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

  return (
    <div className="flex min-h-screen items-center justify-center bg-page p-4">
      <Card className="w-full max-w-sm p-8">
        <h1 className="text-xl font-bold text-navy">{t("admin.title")}</h1>
        {sessionEnded && (
          <Alert tone="info" className="mt-4">
            {t("admin.sessionEnded")}
          </Alert>
        )}
        {error && (
          <Alert tone="danger" className="mt-4">
            {error}
          </Alert>
        )}
        {step.kind === "password" && (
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
              <Input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
            <Button type="submit" block loading={loading}>
              {t("auth.loginTitle")}
            </Button>
          </form>
        )}
        {step.kind !== "password" && (
          <form
            className="mt-6 space-y-4"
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
                <p className="font-semibold text-navy">{t("admin.setup2faTitle")}</p>
                <p className="text-sm text-ink-muted">{t("admin.setup2faBody")}</p>
                <img
                  src={step.qr}
                  alt=""
                  width={200}
                  height={200}
                  className="mx-auto rounded-lg border border-line"
                />
                <p className="text-xs text-ink-muted">
                  {t("admin.secretKey")}:{" "}
                  <code className="select-all break-all font-mono text-navy">{step.secret}</code>
                </p>
              </>
            ) : (
              <p className="text-ink-muted">{t("auth.totpBody")}</p>
            )}
            <Field label={t("auth.otpLabel")}>
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                autoFocus
              />
            </Field>
            <Button type="submit" block loading={loading} disabled={code.length !== 6}>
              {t("auth.verify")}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
