import { Card } from "@healconnect/ui";
import { BadgeCheck, EyeOff, Heart, MessageSquareLock, ShieldCheck, X } from "lucide-react";
import type * as React from "react";
import { useTranslation } from "react-i18next";

/** Centered, quiet frame for standalone auth screens like password reset. */
export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="hc-container flex justify-center py-8 sm:py-14">
      <div className="w-full max-w-md">
        <Card className="rounded-none p-6 sm:p-8">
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

/** Split-panel modal card used by both the auth Dialog overlay and standalone /login & /signup routes. */
export function AuthModalFrame({
  title,
  subtitle,
  mode,
  onModeChange,
  onClose,
  showModeSwitch = true,
  headingLevel = 2,
  footer,
  children,
}: {
  title: string;
  subtitle?: string;
  mode: "login" | "signup";
  onModeChange?: (mode: "login" | "signup") => void;
  onClose?: () => void;
  showModeSwitch?: boolean;
  headingLevel?: 1 | 2;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const H = headingLevel === 1 ? "h1" : "h2";
  const trust = [
    { icon: BadgeCheck, text: t("home.trust1") },
    { icon: EyeOff, text: t("home.trust2") },
    { icon: MessageSquareLock, text: t("home.trust3") },
  ];

  return (
    <div className="w-full overflow-hidden border border-line bg-surface shadow-lift md:grid md:grid-cols-[248px_1fr]">
      {/* Left branding & privacy panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-inverse p-6 text-inverse-fg md:flex">
        <svg
          viewBox="0 0 260 400"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <polygon points="0,400 130,220 260,310 260,400" className="fill-teal/20" />
          <polygon points="0,400 90,295 210,365 260,335 260,400" className="fill-white/5" />
        </svg>

        <div className="relative">
          <div className="flex items-center gap-2 font-bold text-white">
            <span className="flex h-8 w-8 items-center justify-center rounded-control bg-teal">
              <Heart className="h-4 w-4 fill-on-teal text-on-teal" aria-hidden />
            </span>
            <span className="text-base tracking-tight">{t("brand")}</span>
          </div>
          <p className="mt-5 text-lg font-bold leading-snug text-white">{t("auth.welcomeTitle")}</p>
          <p className="mt-1.5 text-sm leading-relaxed text-white/75">{t("auth.welcomeBody")}</p>
        </div>

        <ul className="relative mt-8 space-y-3 border-t border-white/15 pt-4">
          {trust.map((item) => (
            <li key={item.text} className="flex items-center gap-2.5 text-xs text-white/85">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center bg-teal text-on-teal">
                <item.icon className="h-3.5 w-3.5" aria-hidden />
              </span>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Right form panel */}
      <div className="flex flex-col p-5 sm:p-7">
        <div className="flex items-center justify-between gap-3">
          {showModeSwitch && onModeChange ? (
            <div className="inline-flex rounded-full border border-line bg-page p-1">
              <button
                type="button"
                onClick={() => onModeChange("login")}
                aria-pressed={mode === "login"}
                className={`min-h-[36px] rounded-full px-4 text-xs font-semibold transition-colors ${
                  mode === "login" ? "bg-surface text-navy shadow-soft" : "text-ink-muted hover:text-ink"
                }`}
              >
                {t("nav.login")}
              </button>
              <button
                type="button"
                onClick={() => onModeChange("signup")}
                aria-pressed={mode === "signup"}
                className={`min-h-[36px] rounded-full px-4 text-xs font-semibold transition-colors ${
                  mode === "signup" ? "bg-surface text-navy shadow-soft" : "text-ink-muted hover:text-ink"
                }`}
              >
                {t("nav.signup")}
              </button>
            </div>
          ) : (
            <span />
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-page hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>

        <div className="mt-4">
          <H className="text-xl font-bold text-navy sm:text-2xl">{title}</H>
          {subtitle && <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>}
        </div>

        <div className="mt-5">{children}</div>

        {footer && (
          <div className="mt-5 border-t border-line pt-4 text-center text-sm text-ink-muted">{footer}</div>
        )}

        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-ink-muted md:hidden">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal" aria-hidden />
          <span>{t("home.trust3Body")}</span>
        </p>
      </div>
    </div>
  );
}

/** Where to go after login: back to the page that asked, or the role's home. */
export function postLoginPath(role: string, from?: string | null): string {
  if (from && from.startsWith("/") && !from.startsWith("//")) return from;
  if (role === "PROFESSIONAL") return "/pro";
  if (role === "ORG_MANAGER") return "/org";
  return "/bookings";
}
