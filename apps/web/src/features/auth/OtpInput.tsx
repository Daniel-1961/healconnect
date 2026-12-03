import { Button, Field, Input } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";

/** One-time code entry with resend countdown. Uses autocomplete="one-time-code" so Android can fill it. */
export function OtpInput({
  phone,
  onSubmit,
  onResend,
  loading,
  error,
  initialSeconds = 60,
}: {
  phone: string;
  onSubmit: (code: string) => void;
  onResend: () => Promise<number>;
  loading?: boolean;
  error?: string;
  initialSeconds?: number;
}) {
  const { t } = useTranslation();
  const [code, setCode] = React.useState("");
  const [seconds, setSeconds] = React.useState(initialSeconds);
  React.useEffect(() => {
    if (seconds <= 0) return;
    const id = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (code.length === 6) onSubmit(code);
      }}
      className="space-y-4"
    >
      <p className="text-ink-muted">{t("auth.otpBody", { phone })}</p>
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
      <Button
        type="button"
        variant="ghost"
        block
        disabled={seconds > 0}
        onClick={async () => setSeconds(await onResend())}
      >
        {seconds > 0 ? t("auth.resendIn", { seconds }) : t("auth.resend")}
      </Button>
    </form>
  );
}
