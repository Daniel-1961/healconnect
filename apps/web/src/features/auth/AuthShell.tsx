import { Card } from "@healconnect/ui";
import { ShieldCheck } from "lucide-react";
import type * as React from "react";
import { useTranslation } from "react-i18next";

/** Centered, quiet frame for auth screens: one task per screen. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="hc-container flex justify-center py-8 sm:py-14">
      <div className="w-full max-w-md">
        <Card className="p-6 sm:p-8">
          <h1 className="text-2xl font-bold text-navy">{title}</h1>
          {subtitle && <p className="mt-1 text-ink-muted">{subtitle}</p>}
          <div className="mt-6">{children}</div>
        </Card>
        {footer && <div className="mt-5 text-center text-ink-muted">{footer}</div>}
        <p className="mt-6 flex items-center justify-center gap-2 text-sm text-ink-muted">
          <ShieldCheck className="h-4 w-4 text-teal" aria-hidden />
          {t("home.trust3Body")}
        </p>
      </div>
    </div>
  );
}

/** Where to go after login: back to the page that asked, or the role's home. */
export function postLoginPath(role: string, from?: string | null): string {
  if (from && from.startsWith("/") && !from.startsWith("//")) return from;
  if (role === "PROFESSIONAL") return "/pro";
  return "/bookings";
}
