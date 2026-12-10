import { fmtPhone } from "@healconnect/shared";
import { Alert, Button, Field, Input } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { apiErrorMessage } from "../../lib/forms";

/**
 * One-time code entry with resend countdown. Uses autocomplete="one-time-code" so Android can fill it.
 * The countdown starts from the server's own value, a failed resend is explained, and "Change number"
 * goes back to the number (WEB-14).
 */
export function OtpInput({
  phone,
  onSubmit,
  onResend,
  onChangeNumber,
  loading,
  error,
  initialSeconds = 60,
}: {
  phone: string;
  onSubmit: (code: string) => void;
  onResend: () => Promise<number>;
  onChangeNumber: () => void;
  loading?: boolean;
  error?: string;
  initialSeconds?: number;
}) {
  const { t } = useTranslation();
  const [code, setCode] = React.useState("");
  const [seconds, setSeconds] = React.useState(initialSeconds);
  const [resending, setResending] = React.useState(false);
  const [resendError, setResendError] = React.useState<string>();
  const [resent, setResent] = React.useState(false);
  React.useEffect(() => {
    if (seconds <= 0) return;
    const id = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);

  const resend = async () => {
    setResending(true);
    setResendError(undefined);
    setResent(false);
    try {
      setSeconds(await onResend());
      setCode("");
      setResent(true);
    } catch (e) {
      setResendError(apiErrorMessage(t, e));
    } finally {
      setResending(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) onSubmit(code);
      }}
      className="space-y-4"
    >
      <p className="text-ink-muted">{t("auth.otpBody", { phone: fmtPhone(phone) })}</p>
      <Field label={t("auth.otpLabel")} error={error}>
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="text-center text-2xl tracking-[0.5em]"
        />
      </Field>
      <Button type="submit" block size="lg" loading={loading} disabled={code.length !== 6}>
        {t("auth.verify")}
      </Button>
      <div aria-live="polite">
        {resendError && <Alert tone="danger">{resendError}</Alert>}
        {resent && !resendError && <p className="text-center text-sm text-success">{t("auth.codeResent")}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="ghost" onClick={onChangeNumber}>
          {t("auth.changeNumber")}
        </Button>
        <Button type="button" variant="ghost" disabled={seconds > 0} loading={resending} onClick={resend}>
          {seconds > 0 ? t("auth.resendIn", { seconds }) : t("auth.resend")}
        </Button>
      </div>
    </form>
  );
}
