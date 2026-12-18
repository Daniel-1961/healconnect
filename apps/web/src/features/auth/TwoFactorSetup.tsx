// Turning on two-step login: scan the QR code (or type the key) in an authenticator app, then enter a code.
// Used at the first login of accounts that must have it (organization managers) and from the /org area.
import { Alert, Button, Field, Input, Skeleton } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { apiErrorMessage } from "../../lib/forms";

export interface TotpSecret {
  secret: string;
  qr: string; // data URL of the otpauth link
}

export function TwoFactorSetupForm({
  start,
  enable,
  submitLabel,
}: {
  /** Creates the secret on the server (called once). */
  start: () => Promise<TotpSecret>;
  /** Checks the first code and turns two-step login on. */
  enable: (code: string) => Promise<void>;
  submitLabel?: string;
}) {
  const { t } = useTranslation();
  const [secret, setSecret] = React.useState<TotpSecret | null>(null);
  const [startError, setStartError] = React.useState<string>();
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string>();
  const [loading, setLoading] = React.useState(false);
  const started = React.useRef(false);

  const begin = React.useCallback(() => {
    setStartError(undefined);
    start()
      .then(setSecret)
      .catch((e: unknown) => setStartError(apiErrorMessage(t, e)));
  }, [start, t]);
  React.useEffect(() => {
    if (started.current) return;
    started.current = true;
    begin();
  }, [begin]);

  if (startError)
    return (
      <Alert tone="danger">
        <p>{startError}</p>
        <button type="button" className="mt-1 font-semibold underline" onClick={begin}>
          {t("common.retry")}
        </button>
      </Alert>
    );
  if (!secret) return <Skeleton className="h-48" />;

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(undefined);
        try {
          await enable(code);
        } catch (err) {
          setError(apiErrorMessage(t, err));
        } finally {
          setLoading(false);
        }
      }}
    >
      <ol className="list-decimal space-y-1 ps-5 text-sm text-ink-muted">
        <li>{t("twoStep.step1")}</li>
        <li>{t("twoStep.step2")}</li>
        <li>{t("twoStep.step3")}</li>
      </ol>
      <div className="flex flex-col items-center gap-4 border border-line bg-page/45 p-4 sm:flex-row">
        <div className="shrink-0 border border-line bg-white p-2">
          <img src={secret.qr} alt={t("twoStep.qrAlt")} width={164} height={164} className="block" />
        </div>
        <div className="min-w-0 flex-1 space-y-1 text-center sm:text-start">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {t("twoStep.keyLabel")}
          </p>
          <p className="break-all font-mono text-sm text-navy" translate="no">
            {secret.secret}
          </p>
          <p className="text-xs text-ink-muted">{t("twoStep.keyHint")}</p>
        </div>
      </div>
      <Field label={t("twoStep.codeLabel")} error={error}>
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
      </Field>
      <Button type="submit" block loading={loading} disabled={code.length !== 6} className="rounded-full">
        {submitLabel ?? t("twoStep.turnOn")}
      </Button>
    </form>
  );
}
