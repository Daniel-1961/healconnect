// Sign-up with a progress stepper: Account -> About you -> Privacy (Prompt 4, FR-12, FR-16, Prompt 12 consent).
import { type ApiError, type AuthResponse, passwordSchema } from "@healconnect/shared";
import {
  Alert,
  Button,
  Checkbox,
  Field,
  Input,
  PasswordInput,
  Stepper,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@healconnect/ui";
import { Check } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { z } from "zod";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { useAuth } from "./auth-context";
import { AuthModalFrame, postLoginPath } from "./AuthShell";
import { PhoneLogin, type VerifyResponse } from "./LoginPage";

type Account = { kind: "phone"; signupTicket: string } | { kind: "email"; email: string; password: string };

export function SignupModalContent({
  ticketFromLogin,
  from,
  headingLevel = 2,
  onSwitchToLogin,
  onClose,
  onAuthenticated,
}: {
  ticketFromLogin?: string;
  from?: string | null;
  headingLevel?: 1 | 2;
  onSwitchToLogin: () => void;
  onClose?: () => void;
  onAuthenticated?: (r: AuthResponse) => void;
}) {
  const { t, i18n } = useTranslation();
  const { setSession } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = React.useState(ticketFromLogin ? 1 : 0);
  const [account, setAccount] = React.useState<Account | null>(
    ticketFromLogin ? { kind: "phone", signupTicket: ticketFromLogin } : null,
  );
  const [nickname, setNickname] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [anonymous, setAnonymous] = React.useState(true);
  const [consent, setConsent] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const [taken, setTaken] = React.useState(false);
  const [aboutErrors, setAboutErrors] = React.useState<{ nickname?: string; fullName?: string }>({});
  const [loading, setLoading] = React.useState(false);

  const finish = (r: AuthResponse) => {
    setSession(r);
    if (onAuthenticated) onAuthenticated(r);
    else navigate(postLoginPath(r.user.role, from), { replace: true });
  };

  const submit = async () => {
    if (!account) return;
    if (!consent) return setError(t("validation.consent"));
    setLoading(true);
    setError(undefined);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      const body = {
        nickname,
        fullName: fullName || undefined,
        isAnonymous: anonymous,
        language: i18n.language,
        consent: true,
        timezone,
      };
      const r =
        account.kind === "phone"
          ? await api.post<AuthResponse>("/auth/otp/complete", {
              ...body,
              signupTicket: account.signupTicket,
            })
          : await api.post<AuthResponse>("/auth/signup/email", {
              ...body,
              email: account.email,
              password: account.password,
            });
      finish(r);
    } catch (e) {
      setError(apiErrorMessage(t, e));
      // The email or phone already has an account: back to the first step, with a way to log in (WEB-16)
      const code = (e as Partial<ApiError>).code;
      if (code === "EMAIL_TAKEN" || code === "PHONE_TAKEN") {
        setTaken(true);
        setAccount(null);
        setStep(0);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthModalFrame
      title={t("auth.signupTitle")}
      mode="signup"
      showModeSwitch={step === 0}
      onModeChange={(m) => {
        if (m === "login") onSwitchToLogin();
      }}
      onClose={onClose}
      headingLevel={headingLevel}
      footer={
        // "Log in" on every step (WEB-16)
        <>
          {t("auth.haveAccount")}{" "}
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="font-semibold text-teal-dark hover:underline"
          >
            {t("nav.login")}
          </button>
        </>
      }
    >
      <Stepper
        label={t("auth.signupTitle")}
        steps={[t("auth.stepAccount"), t("auth.stepAbout"), t("auth.stepPrivacy")]}
        current={step}
      />
      <div className="mt-5">
        {error && (
          <Alert tone="danger" className="mb-4">
            {error}
            {taken && (
              <button
                type="button"
                onClick={onSwitchToLogin}
                className="mt-1 block font-semibold text-danger underline"
              >
                {t("auth.emailTakenLogin")}
              </button>
            )}
          </Alert>
        )}

        {step === 0 && (
          <Tabs defaultValue="phone">
            <TabsList className="w-full">
              <TabsTrigger value="phone">{t("auth.withPhone")}</TabsTrigger>
              <TabsTrigger value="email">{t("auth.withEmail")}</TabsTrigger>
            </TabsList>
            <TabsContent value="phone">
              <PhoneLogin
                purpose="SIGNUP"
                onDone={(r: VerifyResponse) => {
                  if (r.needsProfile && r.signupTicket) {
                    setAccount({ kind: "phone", signupTicket: r.signupTicket });
                    setStep(1);
                  } else if (r.accessToken && r.user) finish(r as AuthResponse);
                }}
              />
            </TabsContent>
            <TabsContent value="email">
              <EmailAccountStep
                onNext={(email, password) => {
                  setAccount({ kind: "email", email, password });
                  setStep(1);
                }}
              />
            </TabsContent>
          </Tabs>
        )}

        {step === 1 && (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              // The same limits as the server, each shown under its own field
              const next = {
                nickname: nickname.trim().length < 2 ? t("validation.nickname") : undefined,
                fullName:
                  fullName.trim() && fullName.trim().length < 2 ? t("validation.fullName") : undefined,
              };
              setAboutErrors(next);
              if (next.nickname || next.fullName) return;
              setError(undefined);
              setStep(2);
            }}
          >
            <Field label={t("auth.nickname")} hint={t("auth.nicknameHint")} error={aboutErrors.nickname}>
              <Input
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                autoComplete="nickname"
                autoFocus
                maxLength={40}
              />
            </Field>
            <Field
              label={t("auth.fullName")}
              hint={t("auth.fullNameHint")}
              optionalLabel={t("common.optional")}
              error={aboutErrors.fullName}
            >
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                autoComplete="name"
                maxLength={100}
              />
            </Field>
            <Switch
              checked={anonymous}
              onCheckedChange={setAnonymous}
              label={t("auth.anonymous")}
              description={t("auth.anonymousHint")}
            />
            <div className="flex gap-3">
              {/* Back on every step; a verified phone has to be verified again if changed */}
              {ticketFromLogin ? (
                <Button type="button" variant="secondary" onClick={onSwitchToLogin} className="rounded-full">
                  {t("common.back")}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-full"
                  onClick={() => {
                    if (account?.kind === "phone") setAccount(null);
                    setStep(0);
                  }}
                >
                  {t("common.back")}
                </Button>
              )}
              <Button type="submit" size="lg" className="flex-1 rounded-full">
                {t("common.continue")}
              </Button>
            </div>
          </form>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-navy">{t("auth.consentTitle")}</h2>
              <p className="mt-1 text-sm text-ink-muted">{t("auth.consentBody")}</p>
              <ul className="mt-3 space-y-2 text-sm">
                {[t("auth.consentPoint1"), t("auth.consentPoint2"), t("auth.consentPoint3")].map((p) => (
                  <li key={p} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden />
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
              <Link
                to="/privacy"
                target="_blank"
                className="mt-3 inline-block text-sm font-medium text-teal-dark hover:underline"
              >
                {t("auth.readPolicy")}
              </Link>
            </div>
            <Checkbox
              checked={consent}
              onCheckedChange={(v) => setConsent(v === true)}
              label={t("auth.consentAgree")}
            />
            <div className="flex gap-3">
              <Button type="button" variant="secondary" onClick={() => setStep(1)} className="rounded-full">
                {t("common.back")}
              </Button>
              <Button
                size="lg"
                className="flex-1 rounded-full"
                loading={loading}
                disabled={!consent}
                onClick={submit}
              >
                {t("auth.signupTitle")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </AuthModalFrame>
  );
}

export default function SignupPage() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = new URLSearchParams(location.search).get("from");
  const ticketFromLogin = (location.state as { signupTicket?: string } | null)?.signupTicket;

  // Already signed in (and not in the middle of finishing sign-up): nothing to do here
  if (ready && user) return <Navigate to={postLoginPath(user.role, from)} replace />;

  return (
    <div className="flex min-h-[calc(100vh-10rem)] items-center justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-2xl md:max-w-3xl">
        <SignupModalContent
          ticketFromLogin={ticketFromLogin}
          from={from}
          headingLevel={1}
          onClose={() => navigate("/", { replace: true })}
          onSwitchToLogin={() => navigate(`/login${location.search}`)}
        />
      </div>
    </div>
  );
}

function EmailAccountStep({ onNext }: { onNext: (email: string, password: string) => void }) {
  const { t } = useTranslation();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [errors, setErrors] = React.useState<{ email?: string; password?: string }>({});
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const next = {
          email: z.string().email().safeParse(email.trim()).success ? undefined : t("validation.email"),
          password: passwordSchema.safeParse(password).success ? undefined : t("validation.password"),
        };
        setErrors(next);
        if (!next.email && !next.password) onNext(email.trim().toLowerCase(), password);
      }}
    >
      <Field label={t("auth.email")} error={errors.email}>
        <Input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          // Checked when leaving the field, not only at the end (WEB-16)
          onBlur={() =>
            setErrors((x) => ({
              ...x,
              email:
                email.trim() && !z.string().email().safeParse(email.trim()).success
                  ? t("validation.email")
                  : undefined,
            }))
          }
        />
      </Field>
      <Field label={t("auth.password")} hint={t("auth.passwordHint")} error={errors.password}>
        <PasswordInput
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          showLabel={t("auth.showPassword")}
          hideLabel={t("auth.hidePassword")}
        />
      </Field>
      <Button type="submit" block size="lg" className="rounded-full">
        {t("common.continue")}
      </Button>
    </form>
  );
}
