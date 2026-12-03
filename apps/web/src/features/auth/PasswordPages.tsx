import { passwordSchema } from "@healconnect/shared";
import { Alert, Button, Field, Input } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/forms";
import { AuthShell } from "./AuthShell";

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [email, setEmail] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  return (
    <AuthShell title={t("auth.resetTitle")} subtitle={t("auth.resetBody")} footer={<Link to="/login" className="font-semibold text-teal">{t("nav.login")}</Link>}>
      {sent ? (
        <Alert tone="success">{t("auth.resetSent")}</Alert>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setLoading(true);
            await api.post("/auth/password/forgot", { email }).catch(() => undefined);
            setLoading(false);
            setSent(true);
          }}
        >
          <Field label={t("auth.email")}>
            <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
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
  const navigate = useNavigate();
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);
  return (
    <AuthShell title={t("auth.resetTitle")}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!passwordSchema.safeParse(password).success) return setError(t("validation.password"));
          setLoading(true);
          try {
            await api.post("/auth/password/reset", { token: params.get("token"), password });
            navigate("/login", { replace: true, state: { message: t("auth.resetDone") } });
          } catch (err) {
            setError(apiErrorMessage(t, err));
          } finally {
            setLoading(false);
          }
        }}
      >
        <Field label={t("auth.newPassword")} hint={t("auth.passwordHint")} error={error}>
          <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Button type="submit" block size="lg" loading={loading}>
          {t("common.save")}
        </Button>
      </form>
    </AuthShell>
  );
}

export default ForgotPasswordPage;
