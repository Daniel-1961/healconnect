import { type AuthResponse, emailLoginSchema, normalizePhone, phoneSchema } from "@healconnect/shared";
import {
  Alert,
  Button,
  Field,
  Input,
  PhoneInput,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@healconnect/ui";
import { zodResolver } from "@hookform/resolvers/zod";
import * as React from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import type { z } from "zod";
import { ADMIN_URL, api } from "../../lib/api";
import { apiErrorMessage, fieldError } from "../../lib/forms";
import { isStaffRole, takeSessionEnded, useAuth } from "./auth-context";
import { AuthShell, postLoginPath } from "./AuthShell";
import { OtpInput } from "./OtpInput";

type VerifyResponse = Partial<AuthResponse> & {
  needsProfile?: boolean;
  signupTicket?: string;
  twoFactorRequired?: boolean;
  ticket?: string;
};

export default function LoginPage() {
  const { t } = useTranslation();
  const { user, ready, setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = new URLSearchParams(location.search).get("from");
  // Set by the reset page: "Password changed", and the email tab open (WEB-15)
  const state = location.state as { message?: string; tab?: "phone" | "email" } | null;
  const [ended] = React.useState(takeSessionEnded);
  const [totpTicket, setTotpTicket] = React.useState<string | null>(null);
  const [staff, setStaff] = React.useState(false);

  const done = (r: VerifyResponse) => {
    if (r.twoFactorRequired && r.ticket) return setTotpTicket(r.ticket);
    if (r.needsProfile && r.signupTicket)
      return navigate(`/signup${location.search}`, { state: { signupTicket: r.signupTicket } });
    if (r.accessToken && r.user) {
      // Staff are not kept signed in here: end the new session and point to the console (WEB-17)
      if (isStaffRole(r.user.role)) {
        void api.post("/auth/logout").catch(() => undefined);
        setTotpTicket(null);
        return setStaff(true);
      }
      setSession(r as AuthResponse);
      navigate(postLoginPath(r.user.role, from), { replace: true });
    }
  };

  // Already signed in: nothing to do here
  if (ready && user && !staff) return <Navigate to={postLoginPath(user.role, from)} replace />;
  if (staff)
    return (
      <AuthShell title={t("auth.staffTitle")} subtitle={t("auth.staffBody")}>
        {ADMIN_URL && (
          <Button asChild block size="lg">
            <a href={`${ADMIN_URL}/login`}>{t("auth.openConsole")}</a>
          </Button>
        )}
      </AuthShell>
    );
  if (totpTicket) return <TotpStep ticket={totpTicket} onDone={done} />;

  return (
    <AuthShell
      title={t("auth.loginTitle")}
      subtitle={t("auth.welcomeBody")}
      footer={
        <>
          {t("auth.noAccount")}{" "}
          <Link to={`/signup${location.search}`} className="font-semibold text-teal hover:underline">
            {t("nav.signup")}
          </Link>
        </>
      }
    >
      {state?.message && (
        <Alert tone="success" className="mb-4">
          {state.message}
        </Alert>
      )}
      {ended && !state?.message && (
        <Alert tone="info" className="mb-4">
          {t("auth.sessionEnded")}
        </Alert>
      )}
      <Tabs defaultValue={state?.tab ?? "phone"}>
        <TabsList className="w-full">
          <TabsTrigger value="phone">{t("auth.withPhone")}</TabsTrigger>
          <TabsTrigger value="email">{t("auth.withEmail")}</TabsTrigger>
        </TabsList>
        <TabsContent value="phone">
          <PhoneLogin onDone={done} />
        </TabsContent>
        <TabsContent value="email">
          <EmailLogin onDone={done} />
        </TabsContent>
      </Tabs>
    </AuthShell>
  );
}

export function PhoneLogin({
  onDone,
  purpose = "LOGIN",
}: {
  onDone: (r: VerifyResponse) => void;
  purpose?: "LOGIN" | "SIGNUP";
}) {
  const { t } = useTranslation();
  const [phone, setPhone] = React.useState("+251");
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [resendIn, setResendIn] = React.useState(60);
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);

  const send = async (p: string) => {
    const r = await api.post<{ resendInSeconds: number }>("/auth/otp/request", { phone: p, purpose });
    return r.resendInSeconds;
  };

  if (sentTo) {
    return (
      <OtpInput
        phone={sentTo}
        loading={loading}
        error={error}
        initialSeconds={resendIn}
        onResend={() => send(sentTo)}
        onChangeNumber={() => {
          setSentTo(null);
          setError(undefined);
        }}
        onSubmit={async (code) => {
          setLoading(true);
          setError(undefined);
          try {
            onDone(await api.post<VerifyResponse>("/auth/otp/verify", { phone: sentTo, code }));
          } catch (e) {
            setError(apiErrorMessage(t, e));
          } finally {
            setLoading(false);
          }
        }}
      />
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const clean = normalizePhone(phone);
        if (!phoneSchema.safeParse(clean).success) return setError(t("validation.phone"));
        setLoading(true);
        setError(undefined);
        try {
          setResendIn(await send(clean));
          setSentTo(clean);
        } catch (err) {
          setError(apiErrorMessage(t, err));
        } finally {
          setLoading(false);
        }
      }}
    >
      <Field label={t("auth.phone")} hint={t("auth.phoneHint")} error={error}>
        <PhoneInput value={phone} onValueChange={setPhone} />
      </Field>
      <Button type="submit" block size="lg" loading={loading}>
        {t("auth.sendCode")}
      </Button>
    </form>
  );
}

function EmailLogin({ onDone }: { onDone: (r: VerifyResponse) => void }) {
  const { t } = useTranslation();
  const [serverError, setServerError] = React.useState<string>();
  const form = useForm<z.input<typeof emailLoginSchema>>({ resolver: zodResolver(emailLoginSchema) });
  const { errors, isSubmitting } = form.formState;
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={form.handleSubmit(async (values) => {
        setServerError(undefined);
        try {
          onDone(await api.post<VerifyResponse>("/auth/login", values));
        } catch (e) {
          setServerError(apiErrorMessage(t, e));
        }
      })}
    >
      {serverError && <Alert tone="danger">{serverError}</Alert>}
      <Field label={t("auth.email")} error={fieldError(t, "email", errors.email)}>
        <Input type="email" autoComplete="email" {...form.register("email")} />
      </Field>
      <Field label={t("auth.password")} error={errors.password && t("validation.required")}>
        <Input type="password" autoComplete="current-password" {...form.register("password")} />
      </Field>
      <div className="text-right">
        <Link to="/forgot-password" className="text-sm font-medium text-teal hover:underline">
          {t("auth.forgot")}
        </Link>
      </div>
      <Button type="submit" block size="lg" loading={isSubmitting}>
        {t("auth.loginTitle")}
      </Button>
    </form>
  );
}

function TotpStep({ ticket, onDone }: { ticket: string; onDone: (r: VerifyResponse) => void }) {
  const { t } = useTranslation();
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);
  return (
    <AuthShell title={t("auth.totpTitle")} subtitle={t("auth.totpBody")}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setLoading(true);
          try {
            onDone(await api.post<VerifyResponse>("/auth/2fa/verify", { ticket, totp: code }));
          } catch (err) {
            setError(apiErrorMessage(t, err));
          } finally {
            setLoading(false);
          }
        }}
      >
        <Field label={t("auth.otpLabel")} error={error}>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            autoFocus
          />
        </Field>
        <Button type="submit" block size="lg" loading={loading} disabled={code.length !== 6}>
          {t("auth.verify")}
        </Button>
      </form>
    </AuthShell>
  );
}

export type { VerifyResponse };
