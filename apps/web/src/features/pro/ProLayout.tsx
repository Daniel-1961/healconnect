// Professional portal shell. Clean and fast: professionals are busy (Prompt 6).
import { Alert, Avatar, Button, Spinner } from "@healconnect/ui";
import {
  Building2,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  HeartHandshake,
  Hourglass,
  LayoutDashboard,
  type LucideIcon,
  Settings,
  Wallet,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { assetUrl } from "../../lib/api";
import { useCareDecisionsDue, useProCarePlans } from "../careplans/api";
import { type ProMe, useProMe } from "./api";

/** Structured sharp panel used across all Professional Portal pages. */
export function ProPanel({
  title,
  icon: Icon,
  action,
  children,
  className = "",
  bodyClassName = "p-5",
}: {
  title?: React.ReactNode;
  icon?: LucideIcon;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`border border-line bg-surface shadow-soft ${className}`}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-page/60 px-5 py-3.5">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-navy">
            {Icon && <Icon className="h-4 w-4 shrink-0 text-teal" aria-hidden />}
            <span>{title}</span>
          </h2>
          {action}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/** Crisp full-width page header strip inside the professional portal workspace. */
export function ProHeaderBar({
  title,
  description,
  actions,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 border border-line border-l-4 border-l-teal bg-surface p-5 shadow-soft sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-navy">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function ProLayout() {
  const { t } = useTranslation();
  const me = useProMe();
  const location = useLocation();
  if (me.isLoading) return <Spinner label={t("common.loading")} className="py-24" />;
  if (!me.data)
    return (
      <div className="hc-container py-8">
        <LoadError headingLevel={1} onRetry={me.refetch} />
      </div>
    );
  const status = me.data.status;
  const onOnboarding = location.pathname.startsWith("/pro/onboarding");

  // Not yet approved: only onboarding and the status screen
  if (status === "DRAFT" || status === "NEEDS_INFO" || status === "REJECTED") {
    if (!onOnboarding) return <Navigate to="/pro/onboarding" replace />;
    return <Outlet />;
  }
  if (status === "PENDING_REVIEW") return <PendingScreen />;
  return <ApprovedLayout profile={me.data} />;
}

/** Plans that need the professional plus sessions still waiting for a next-steps decision. */
function useCareCount() {
  const attention = useProCarePlans("attention");
  const decisions = useCareDecisionsDue();
  return (attention.data?.length ?? 0) + (decisions.data?.length ?? 0);
}

function ApprovedLayout({ profile }: { profile: ProMe }) {
  const { t } = useTranslation();
  const careCount = useCareCount();

  // `wideOnly`: kept off the phone tab bar (six tabs fit); phones reach it from the dashboard instead
  const links: {
    to: string;
    end?: boolean;
    icon: LucideIcon;
    label: string;
    count?: number;
    wideOnly?: boolean;
  }[] = [
    { to: "/pro", end: true, icon: LayoutDashboard, label: t("pro.dashboard") },
    { to: "/pro/bookings", icon: ClipboardList, label: t("pro.bookings") },
    { to: "/pro/care", icon: HeartHandshake, label: t("care.nav"), count: careCount },
    { to: "/pro/availability", icon: CalendarDays, label: t("pro.calendar") },
    { to: "/pro/earnings", icon: Wallet, label: t("pro.earnings") },
    { to: "/pro/organization", icon: Building2, label: t("org.nav"), wideOnly: true },
    { to: "/pro/onboarding", icon: Settings, label: t("pro.settings") },
  ];
  const displayName = profile.personal.title
    ? `${profile.personal.title} ${profile.personal.fullName}`
    : profile.personal.fullName;

  return (
    <div className="w-full pb-20 lg:-mb-10 lg:grid lg:min-h-[calc(100vh-4rem)] lg:grid-cols-[268px_1fr] lg:pb-0">
      {/* Wide screens: dark slate-navy sidebar rail */}
      <aside className="hidden border-r border-white/10 bg-[#243E54] text-white dark:bg-[#162330] lg:block">
        <div className="sticky top-16 flex h-[calc(100vh-4rem)] flex-col justify-between overflow-y-auto p-5">
          <div className="space-y-5">
            <div className="border-b border-white/15 pb-5">
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#7AD3C8]">
                {t("nav.proPortal")}
              </p>
              <div className="mt-3.5 flex items-center gap-3">
                <Avatar
                  name={profile.personal.fullName}
                  src={assetUrl(profile.photoUrl)}
                  size={44}
                  className="shrink-0 ring-2 ring-white/20"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{displayName}</p>
                  <p className="truncate text-xs text-white/70">{t(`types.${profile.professionalType}`)}</p>
                </div>
              </div>
              {profile.completeness.percent < 100 && (
                <div className="mt-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-white/75">
                    <span>{t("pro.completeness")}</span>
                    <span className="font-semibold text-white">{profile.completeness.percent}%</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-[#38B2AC]"
                      style={{ width: `${profile.completeness.percent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <nav aria-label={t("pro.portalNav")} className="flex flex-col gap-1.5">
              {links.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end={l.end}
                  className={({ isActive }) =>
                    `group flex min-h-touch items-center justify-between gap-2 rounded-sm px-3.5 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-teal text-white shadow-sm"
                        : "text-white/80 hover:bg-white/10 hover:text-white"
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className="flex min-w-0 items-center gap-3">
                        <l.icon
                          className={`h-4 w-4 shrink-0 ${isActive ? "text-white" : "text-white/70 group-hover:text-white"}`}
                          aria-hidden
                        />
                        <span className="truncate">{l.label}</span>
                      </span>
                      {l.count ? (
                        <span className="min-w-[1.5rem] rounded-full bg-warning px-1.5 text-center text-xs font-bold text-white">
                          <span className="sr-only">{t("care.navCount", { count: l.count })}</span>
                          <span aria-hidden>{l.count}</span>
                        </span>
                      ) : (
                        isActive && <ChevronRight className="h-4 w-4 shrink-0 text-white/85" aria-hidden />
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
          </div>

          {profile.status === "APPROVED" && (
            <div className="mt-6 border-t border-white/15 pt-4">
              <Link
                to={`/professionals/${profile.slug}`}
                className="flex min-h-touch w-full items-center justify-between gap-2 rounded-sm border border-white/20 bg-white/10 px-3.5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/15"
              >
                <span className="truncate">{t("pro.viewPublic")}</span>
                <ExternalLink className="h-4 w-4 shrink-0 text-white/80" aria-hidden />
              </Link>
            </div>
          )}
        </div>
      </aside>

      {/* Phones and tablets: a tab bar at the bottom, so every section is one tap away (PRO-23) */}
      <nav
        aria-label={t("pro.portalNav")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-soft backdrop-blur lg:hidden"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-6">
          {links
            .filter((l) => !l.wideOnly)
            .map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end={l.end}
                  className={({ isActive }) =>
                    `flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 text-center text-[11px] font-medium leading-tight ${isActive ? "text-teal-dark" : "text-ink-muted hover:text-ink"}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span className="relative">
                        <l.icon className={`h-5 w-5 ${isActive ? "text-teal" : ""}`} aria-hidden />
                        {!!l.count && (
                          <span className="absolute -right-2 -top-1.5 min-w-[1rem] rounded-full bg-warning px-1 text-[10px] font-bold leading-4 text-white">
                            <span className="sr-only">{t("care.navCount", { count: l.count })}</span>
                            <span aria-hidden>{l.count}</span>
                          </span>
                        )}
                      </span>
                      <span className="line-clamp-2 break-words">{l.label}</span>
                    </>
                  )}
                </NavLink>
              </li>
            ))}
        </ul>
      </nav>

      {/* Main workspace content */}
      <div className="min-w-0 px-4 py-6 sm:px-8 lg:px-10 lg:py-8 lg:pb-16">
        <StatusNotes me={profile} />
        <Outlet />
      </div>
    </div>
  );
}

function PendingScreen() {
  const { t } = useTranslation();
  return (
    <div className="hc-container flex justify-center py-16">
      <div className="w-full max-w-lg border border-line border-t-4 border-t-teal bg-surface p-8 text-center shadow-soft">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-teal-soft">
          <Hourglass className="h-8 w-8 text-teal" aria-hidden />
        </span>
        <h1 className="mt-5 text-2xl font-bold text-navy">{t("pro.pendingTitle")}</h1>
        <p className="mt-2 text-ink-muted">{t("pro.pendingBody")}</p>
        <p className="mt-2 text-sm text-ink-muted">{t("pro.pendingNext")}</p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Button asChild variant="secondary">
            <Link to="/">{t("common.goHome")}</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link to="/support">{t("pro.contactSupport")}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * What the profile's state means and what to do (PRO-21, PRO-22, PRO-10): paused with the reason, changes
 * waiting for review, a question from the team, and a mobile shortcut to the public profile.
 */
function StatusNotes({ me }: { me: ProMe }) {
  const { t } = useTranslation();
  const pending = (me.pendingChanges ?? {}) as { type?: unknown; license?: unknown; infoRequest?: string };
  const waiting = (["type", "license"] as const).filter((k) => pending[k] !== undefined);
  const hasNotes =
    me.status === "SUSPENDED" || !!pending.infoRequest || waiting.length > 0 || me.status === "APPROVED";
  if (!hasNotes) return null;
  return (
    <div
      className={`space-y-3 ${me.status === "APPROVED" && !pending.infoRequest && !waiting.length ? "mb-4 lg:hidden" : "mb-5"}`}
    >
      {me.status === "SUSPENDED" && (
        <Alert tone="warning" title={t("pro.suspendedTitle")}>
          <p>{t("pro.suspendedBody")}</p>
          {me.rejectionReason && (
            <p className="mt-1">{t("pro.statusReason", { reason: me.rejectionReason })}</p>
          )}
          <Link to="/support" className="mt-1 inline-flex min-h-touch items-center font-semibold underline">
            {t("pro.contactSupport")}
          </Link>
        </Alert>
      )}
      {pending.infoRequest && (
        <Alert tone="warning" title={t("pro.infoRequestTitle")}>
          <p className="whitespace-pre-wrap">{pending.infoRequest}</p>
          <Link
            to="/pro/onboarding"
            className="mt-1 inline-flex min-h-touch items-center font-semibold underline"
          >
            {t("pro.updateSettings")}
          </Link>
        </Alert>
      )}
      {waiting.length > 0 && (
        <Alert tone="info" title={t("pro.pendingChangesTitle")}>
          {t("pro.pendingChangesBody", { list: waiting.map((k) => t(`pro.pendingKinds.${k}`)).join(", ") })}
        </Alert>
      )}
      {me.status === "APPROVED" && (
        <div className="flex justify-end lg:hidden">
          <Link
            to={`/professionals/${me.slug}`}
            className="inline-flex min-h-touch items-center gap-1.5 text-sm font-semibold text-teal"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            {t("pro.viewPublic")}
          </Link>
        </div>
      )}
    </div>
  );
}
