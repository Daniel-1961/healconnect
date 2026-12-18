import { type AuthResponse, emailLoginSchema, normalizePhone, phoneSchema } from "@healconnect/shared";
import {
  Alert,
  Button,
  Field,
  Input,
  PasswordInput,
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
import { AuthModalFrame, postLoginPath } from "./AuthShell";
import { OtpInput } from "./OtpInput";
import { type TotpSecret, TwoFactorSetupForm } from "./TwoFactorSetup";

type VerifyResponse = Partial<AuthResponse> & {
  needsProfile?: boolean;
  signupTicket?: string;
  twoFactorRequired?: boolean;
  /** Accounts that must use two-step login (organization managers) set it up before their first sign-in. */
  twoFactorSetupRequired?: boolean;
  ticket?: string;
};

export function LoginModalContent({
  initialTab = "phone",
  initialMessage,
  from,
  headingLevel = 2,
  onSwitchToSignup,
  onClose,
  onAuthenticated,
}: {
  initialTab?: "phone" | "email";
  initialMessage?: string;
  from?: string | null;
  headingLevel?: 1 | 2;
  onSwitchToSignup: (signupTicket?: string) => void;
  onClose?: () => void;
  onAuthenticated?: (r: AuthResponse) => void;
}) {
  const { t } = useTranslation();
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [ended] = React.useState(takeSessionEnded);
  const [totpTicket, setTotpTicket] = React.useState<string | null>(null);
  const [setupTicket, setSetupTicket] = React.useState<string | null>(null);
  const [staff, setStaff] = React.useState(false);

  const done = (r: VerifyResponse) => {
    if (r.twoFactorSetupRequired && r.ticket) return setSetupTicket(r.ticket);
    if (r.twoFactorRequired && r.ticket) return setTotpTicket(r.ticket);
    if (r.needsProfile && r.signupTicket) return onSwitchToSignup(r.signupTicket);
    if (r.accessToken && r.user) {
      // Staff are not kept signed in here: end the new session and point to the console (WEB-17)
      if (isStaffRole(r.user.role)) {
        void api.post("/auth/logout").catch(() => undefined);
        setTotpTicket(null);
        return setStaff(true);
      }
      const authRes = r as AuthResponse;
      setSession(authRes);
      if (onAuthenticated) onAuthenticated(authRes);
      else navigate(postLoginPath(authRes.user.role, from), { replace: true });
    }
  };

  if (staff) {
    return (
      <AuthModalFrame
        title={t("auth.staffTitle")}
        subtitle={t("auth.staffBody")}
        mode="login"
        showModeSwitch={false}
        headingLevel={headingLevel}
        onClose={onClose}
      >
        {ADMIN_URL && (
          <Button asChild block size="lg" className="rounded-full">
            <a href={`${ADMIN_URL}/login`}>{t("auth.openConsole")}</a>
          </Button>
        )}
      </AuthModalFrame>
    );
  }

  if (totpTicket) {
    return <TotpStep ticket={totpTicket} onDone={done} onClose={onClose} headingLevel={headingLevel} />;
  }
  if (setupTicket) {
    return <TotpSetupStep ticket={setupTicket} onDone={done} onClose={onClose} headingLevel={headingLevel} />;
  }

  return (
    <AuthModalFrame
      title={t("auth.loginTitle")}
      subtitle={t("auth.welcomeBody")}
      mode="login"
      onModeChange={(m) => {
        if (m === "signup") onSwitchToSignup();
      }}
      onClose={onClose}
      headingLevel={headingLevel}
      footer={
        <>
          {t("auth.noAccount")}{" "}
          <button
            type="button"
            onClick={() => onSwitchToSignup()}
            className="font-semibold text-teal-dark hover:underline"
          >
            {t("nav.signup")}
          </button>
        </>
      }
    >
      {initialMessage && (
        <Alert tone="success" className="mb-4">
          {initialMessage}
        </Alert>
      )}
      {ended && !initialMessage && (
        <Alert tone="info" className="mb-4">
          {t("auth.sessionEnded")}
        </Alert>
      )}
      <Tabs defaultValue={initialTab}>
        <TabsList className="w-full">
          <TabsTrigger value="phone">{t("auth.withPhone")}</TabsTrigger>
          <TabsTrigger value="email">{t("auth.withEmail")}</TabsTrigger>
        </TabsList>
        <TabsContent value="phone">
          <PhoneLogin onDone={done} />
        </TabsContent>
        <TabsContent value="email">
          <EmailLogin onDone={done} onForgot={onClose} />
        </TabsContent>
      </Tabs>
    </AuthModalFrame>
  );
}

export default function LoginPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = new URLSearchParams(location.search).get("from");
  // Set by the reset page: "Password changed", and the email tab open (WEB-15)
  const state = location.state as { message?: string; tab?: "phone" | "email" } | null;

  // Already signed in: nothing to do here
  if (ready && user) return <Navigate to={postLoginPath(user.role, from)} replace />;

  return (
    <div className="flex min-h-[calc(100vh-10rem)] items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-2xl md:max-w-3xl">
        <LoginModalContent
          initialTab={state?.tab ?? "phone"}
          initialMessage={state?.message}
          from={from}
          headingLevel={1}
          onClose={() => navigate("/", { replace: true })}
          onSwitchToSignup={(signupTicket) =>
            navigate(`/signup${location.search}`, {
              state: signupTicket ? { signupTicket } : undefined,
            })
          }
        />
      </div>
    </div>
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
      <Button type="submit" block size="lg" loading={loading} className="rounded-full">
        {t("auth.sendCode")}
      </Button>
    </form>
  );
}

function EmailLogin({ onDone, onForgot }: { onDone: (r: VerifyResponse) => void; onForgot?: () => void }) {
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
        <PasswordInput
          autoComplete="current-password"
          showLabel={t("auth.showPassword")}
          hideLabel={t("auth.hidePassword")}
          {...form.register("password")}
        />
      </Field>
      <div className="text-right">
        <Link
          to="/forgot-password"
          onClick={() => onForgot?.()}
          className="text-sm font-medium text-teal-dark hover:underline"
        >
          {t("auth.forgot")}
        </Link>
      </div>
      <Button type="submit" block size="lg" loading={isSubmitting} className="rounded-full">
        {t("auth.loginTitle")}
      </Button>
    </form>
  );
}

function TotpStep({
  ticket,
  onDone,
  onClose,
  headingLevel = 2,
}: {
  ticket: string;
  onDone: (r: VerifyResponse) => void;
  onClose?: () => void;
  headingLevel?: 1 | 2;
}) {
  const { t } = useTranslation();
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);
  return (
    <AuthModalFrame
      title={t("auth.totpTitle")}
      subtitle={t("auth.totpBody")}
      mode="login"
      showModeSwitch={false}
      headingLevel={headingLevel}
      onClose={onClose}
    >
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
        <Button
          type="submit"
          block
          size="lg"
          loading={loading}
          disabled={code.length !== 6}
          className="rounded-full"
        >
          {t("auth.verify")}
        </Button>
      </form>
    </AuthModalFrame>
  );
}

/** First sign-in of an account that must use two-step login: turn it on, which also signs in. */
export function TotpSetupStep({
  ticket,
  onDone,
  onClose,
  headingLevel = 2,
}: {
  ticket: string;
  onDone: (r: VerifyResponse) => void;
  onClose?: () => void;
  headingLevel?: 1 | 2;
}) {
  const { t } = useTranslation();
  const start = React.useCallback(() => api.post<TotpSecret>("/auth/2fa/setup", { ticket }), [ticket]);
  const enable = React.useCallback(
    async (code: string) =>
      onDone(await api.post<VerifyResponse>("/auth/2fa/enable", { ticket, totp: code })),
    [ticket, onDone],
  );
  return (
    <AuthModalFrame
      title={t("twoStep.setupTitle")}
      subtitle={t("twoStep.setupBody")}
      mode="login"
      showModeSwitch={false}
      headingLevel={headingLevel}
      onClose={onClose}
    >
      <TwoFactorSetupForm start={start} enable={enable} submitLabel={t("twoStep.turnOnAndLogin")} />
    </AuthModalFrame>
  );
}

export type { VerifyResponse };
