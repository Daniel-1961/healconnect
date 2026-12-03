// Prompt 12: language choice on first visit.
import { Dialog } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { hasChosenLanguage } from "../../i18n";
import { useChangeLanguage } from "./AppLayout";

const OPTIONS = [
  { code: "am", label: "አማርኛ", sub: "Amharic" },
  { code: "om", label: "Afaan Oromoo", sub: "Afaan Oromo" },
  { code: "en", label: "English", sub: "English" },
];

export function LanguageFirstVisit() {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(() => !hasChosenLanguage());
  const change = useChangeLanguage();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && (change("en"), setOpen(false))} title="ቋንቋ ይምረጡ · Afaan filadhu · Choose language" closeLabel={t("common.close")}>
      <div className="grid gap-2">
        {OPTIONS.map((o) => (
          <button
            key={o.code}
            type="button"
            lang={o.code}
            onClick={() => {
              change(o.code);
              setOpen(false);
            }}
            className="flex min-h-[60px] items-center justify-between rounded-card border border-line bg-surface px-5 text-left hover:border-teal hover:bg-teal-soft"
          >
            <span className="text-lg font-semibold text-navy">{o.label}</span>
            <span className="text-sm text-ink-muted">{o.sub}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
