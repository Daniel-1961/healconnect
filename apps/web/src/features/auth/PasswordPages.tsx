import { type ApiError, passwordSchema } from "@healconnect/shared";
import { Alert, Button, Field, Input } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { AuthShell } from "./AuthShell";

const loginLink = (label: string) => (
  <Link
    to="/login"
    className="inline-flex min-h-touch items-center font-semibold text-teal-dark hover:underline"
  >
    {label}
  </Link>
);

/**
 * The server answers the same whether or not the email has an account, so "sent" is shown for any answer
 * from it. A network failure or "too many tries" is not an answer: it is shown, with the form kept (WEB-15).
 */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [fieldError, setFieldError] = React.useState<string>();
  const [error, setError] = React.useState<string>();
  return (
    <AuthShell title={t("auth.resetTitle")} subtitle={t("auth.resetBody")} footer={loginLink(t("nav.login"))}>
      {sent ? (
        <Alert tone="success">{t("auth.resetSent")}</Alert>
      ) : (
        <form
          className="space-y-4"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            const clean = email.trim().toLowerCase();
            if (!z.string().email().safeParse(clean).success) return setFieldError(t("validation.email"));
            setFieldError(undefined);
            setError(undefined);
            setLoading(true);
            try {
              await api.post("/auth/password/forgot", { email: clean });
              setSent(true);
            } catch (err) {
              const status = (err as Partial<ApiError>).status;
              // Validation and other "no" answers still say "sent", to give nothing away
              if (status && status < 500 && status !== 429) setSent(true);
              else setError(apiErrorMessage(t, err));
            } finally {
              setLoading(false);
            }
          }}
        >
          {error && (
            <Alert tone="danger" aria-live="assertive">
              {error}
            </Alert>
          )}
          <Field label={t("auth.email")} error={fieldError}>
            <Input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Button type="submit" block size="lg" loading={loading}>
            {t("common.continue")}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get("token");
  const navigate = useNavigate();
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [expired, setExpired] = React.useState(!token);
  const [loading, setLoading] = React.useState(false);

  // A missing or used link cannot work: say so and offer a new one instead of a form that fails
  if (expired)
    return (
      <AuthShell title={t("auth.resetTitle")} footer={loginLink(t("nav.login"))}>
        <Alert tone="warning">{t("auth.resetLinkMissing")}</Alert>
        <Button asChild block size="lg" className="mt-4">
          <Link to="/forgot-password">{t("auth.sendNewLink")}</Link>
        </Button>
      </AuthShell>
    );

  return (
    <AuthShell title={t("auth.resetTitle")} footer={loginLink(t("nav.login"))}>
      <form
        className="space-y-4"
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (!passwordSchema.safeParse(password).success) return setError(t("validation.password"));
          setError(undefined);
          setLoading(true);
          try {
            await api.post("/auth/password/reset", { token, password });
            navigate("/login", { replace: true, state: { message: t("auth.resetDone"), tab: "email" } });
          } catch (err) {
            if ((err as Partial<ApiError>).code === "RESET_INVALID") setExpired(true);
            else setError(apiErrorMessage(t, err));
          } finally {
            setLoading(false);
          }
        }}
      >
        <Field label={t("auth.newPassword")} hint={t("auth.passwordHint")} error={error}>
          <Input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" block size="lg" loading={loading}>
          {t("common.save")}
        </Button>
      </form>
    </AuthShell>
  );
}

export default ForgotPasswordPage;
