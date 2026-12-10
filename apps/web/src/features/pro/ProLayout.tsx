// Professional portal shell. Clean and fast: professionals are busy (Prompt 6).
import { Button, Card, Spinner } from "@healconnect/ui";
import { CalendarDays, ClipboardList, Hourglass, LayoutDashboard, Settings, Wallet } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { useProMe } from "./api";

export function ProLayout() {
  const { t } = useTranslation();
  const me = useProMe();
  const location = useLocation();
  if (me.isLoading) return <Spinner label={t("common.loading")} className="py-24" />;
  if (!me.data) return null;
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
    { to: "/pro/calendar", icon: CalendarDays, label: t("pro.calendar") },
    { to: "/pro/earnings", icon: Wallet, label: t("pro.earnings") },
    { to: "/pro/onboarding", icon: Settings, label: t("pro.settings") },
  ];
  return (
    <div className="hc-container py-6 sm:py-8">
      {status === "SUSPENDED" && (
        <Card className="mb-4 border-warning/40 bg-warning/10">
          <p className="font-semibold text-navy">{t("pro.suspendedTitle")}</p>
        </Card>
      )}
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav
          aria-label={t("pro.portal")}
          className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0"
        >
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) =>
                `flex min-h-touch shrink-0 items-center gap-2 rounded-control px-3 text-sm font-medium ${isActive ? "bg-teal text-on-teal" : "text-ink hover:bg-surface"}`
              }
            >
              <l.icon className="h-4 w-4" aria-hidden />
              {l.label}
            </NavLink>
          ))}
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
        <Button asChild variant="secondary" className="mt-6">
          <Link to="/">{t("common.goHome")}</Link>
        </Button>
      </Card>
    </div>
  );
}
