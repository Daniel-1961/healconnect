// Professional portal shell. Clean and fast: professionals are busy (Prompt 6).
import { Alert, Button, Card, Spinner } from "@healconnect/ui";
import {
  CalendarDays,
  ClipboardList,
  ExternalLink,
  Hourglass,
  LayoutDashboard,
  Settings,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { type ProMe, useProMe } from "./api";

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

  const links = [
    { to: "/pro", end: true, icon: LayoutDashboard, label: t("pro.dashboard") },
    { to: "/pro/bookings", icon: ClipboardList, label: t("pro.bookings") },
    { to: "/pro/availability", icon: CalendarDays, label: t("pro.calendar") },
    { to: "/pro/earnings", icon: Wallet, label: t("pro.earnings") },
    { to: "/pro/onboarding", icon: Settings, label: t("pro.settings") },
  ];
  return (
    <div className="hc-container py-6 sm:py-8">
      <StatusNotes me={me.data} />
      <div className="grid gap-6 pb-20 lg:grid-cols-[220px_1fr] lg:pb-0">
        {/* Wide screens: a side menu */}
        <nav aria-label={t("pro.portalNav")} className="hidden flex-col gap-1 lg:flex">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) =>
                `flex min-h-touch items-center gap-2 rounded-control px-3 text-sm font-medium ${isActive ? "bg-teal text-on-teal" : "text-ink hover:bg-surface"}`
              }
            >
              <l.icon className="h-4 w-4" aria-hidden />
              {l.label}
            </NavLink>
          ))}
        </nav>
        {/* Phones and tablets: a tab bar at the bottom, so every section is one tap away (PRO-23) */}
        <nav
          aria-label={t("pro.portalNav")}
          className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        >
          <ul className="mx-auto grid max-w-xl grid-cols-5">
            {links.map((l) => (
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
                      <l.icon className={`h-5 w-5 ${isActive ? "text-teal" : ""}`} aria-hidden />
                      <span className="line-clamp-2 break-words">{l.label}</span>
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

function PendingScreen() {
  const { t } = useTranslation();
  return (
    <div className="hc-container flex justify-center py-16">
      <Card className="max-w-lg p-8 text-center">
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
      </Card>
    </div>
  );
}

/**
 * What the profile's state means and what to do (PRO-21, PRO-22, PRO-10): paused with the reason, changes
 * waiting for review, a question from the team, and a link to the public profile.
 */
function StatusNotes({ me }: { me: ProMe }) {
  const { t } = useTranslation();
  const pending = (me.pendingChanges ?? {}) as { type?: unknown; license?: unknown; infoRequest?: string };
  const waiting = (["type", "license"] as const).filter((k) => pending[k] !== undefined);
  return (
    <div className="mb-4 space-y-3">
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
        <div className="flex justify-end">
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
