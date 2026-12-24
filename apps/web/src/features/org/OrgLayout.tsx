// The organization area (/org) for the owner and managers. Members work from their own professional portal.
import { ApiError, type OrgAreaDto } from "@healconnect/shared";
import { Alert, Button, EmptyState, Spinner } from "@healconnect/ui";
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  CalendarClock,
  ChevronRight,
  LayoutDashboard,
  type LucideIcon,
  ReceiptText,
  ShieldCheck,
  Star,
  Tags,
  Users,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useOutletContext } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { useOrgArea } from "./api";

export const useOrgContext = () => useOutletContext<OrgAreaDto>();

export function OrgLayout() {
  const { t } = useTranslation();
  const q = useOrgArea();
  if (q.isLoading) return <Spinner label={t("common.loading")} className="py-24" />;
  if (q.isError) {
    if (q.error instanceof ApiError && q.error.code === "ORG_NOT_FOUND")
      return (
        <div className="hc-container max-w-xl py-16">
          <EmptyState
            headingLevel={1}
            icon={Building2}
            title={t("orgArea.noOrgTitle")}
            description={t("orgArea.noOrgBody")}
            action={
              <Button asChild className="rounded-full">
                <Link to="/pro/organization">{t("orgArea.openApplication")}</Link>
              </Button>
            }
          />
        </div>
      );
    return (
      <div className="hc-container py-8">
        <LoadError headingLevel={1} onRetry={q.refetch} />
      </div>
    );
  }
  const area = q.data!;
  const status = area.organization.status;
  // Before approval the owner works on the application in the professional portal
  if (status !== "APPROVED" && status !== "SUSPENDED")
    return (
      <div className="hc-container max-w-xl py-16">
        <EmptyState
          headingLevel={1}
          icon={Building2}
          title={t("orgArea.notApprovedTitle", { name: area.organization.name })}
          description={t("orgArea.notApprovedBody")}
          action={
            area.role === "OWNER" ? (
              <Button asChild className="rounded-full">
                <Link to="/pro/organization">{t("orgArea.openApplication")}</Link>
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  return <AreaShell area={area} />;
}

function AreaShell({ area }: { area: OrgAreaDto }) {
  const { t } = useTranslation();
  const links: { to: string; end?: boolean; icon: LucideIcon; label: string }[] = [
    { to: "/org", end: true, icon: LayoutDashboard, label: t("orgArea.overview") },
    { to: "/org/bookings", icon: CalendarCheck, label: t("orgBookings.nav") },
    { to: "/org/members", icon: Users, label: t("orgArea.members") },
    { to: "/org/calendar", icon: CalendarClock, label: t("orgCal.nav") },
    { to: "/org/prices", icon: Tags, label: t("orgFees.nav") },
    { to: "/org/reviews", icon: Star, label: t("orgMoney.reviewsNav") },
    { to: "/org/managers", icon: ShieldCheck, label: t("orgArea.managers") },
    // Money matters are the owner's
    ...(area.role === "OWNER"
      ? [
          { to: "/org/earnings", icon: Wallet, label: t("orgMoney.nav") },
          { to: "/org/subscription", icon: ReceiptText, label: t("orgSub.nav") },
        ]
      : []),
  ];
  return (
    <div className="w-full pb-20 lg:-mb-10 lg:grid lg:min-h-[calc(100vh-4rem)] lg:grid-cols-[268px_1fr] lg:pb-0">
      <aside className="hidden border-r border-white/10 bg-[#243E54] text-white dark:bg-[#162330] lg:block">
        <div className="sticky top-16 flex h-[calc(100vh-4rem)] flex-col justify-between overflow-y-auto p-5">
          <div className="space-y-5">
            <div className="border-b border-white/15 pb-5">
              <p className="text-[11px] font-bold uppercase tracking-widest text-[#7AD3C8]">
                {t("orgArea.portal")}
              </p>
              <p className="mt-3 truncate text-base font-semibold text-white">{area.organization.name}</p>
              <p className="text-xs text-white/70">{t(`orgArea.role.${area.role}`)}</p>
            </div>
            <nav aria-label={t("orgArea.nav")} className="flex flex-col gap-1.5">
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
                      {isActive && <ChevronRight className="h-4 w-4 shrink-0 text-white/85" aria-hidden />}
                    </>
                  )}
                </NavLink>
              ))}
            </nav>
          </div>
          {area.role === "OWNER" && (
            <div className="mt-6 border-t border-white/15 pt-4">
              <Link
                to="/pro"
                className="flex min-h-touch w-full items-center gap-2 rounded-sm border border-white/20 bg-white/10 px-3.5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/15"
              >
                <ArrowLeft className="h-4 w-4 shrink-0 text-white/80" aria-hidden />
                <span className="truncate">{t("orgArea.backToPortal")}</span>
              </Link>
            </div>
          )}
        </div>
      </aside>

      <nav
        aria-label={t("orgArea.nav")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] shadow-soft backdrop-blur lg:hidden"
      >
        {/* Up to nine tabs: they share the width, and scroll sideways on narrow phones */}
        <ul className="mx-auto flex max-w-3xl overflow-x-auto">
          {links.map((l) => (
            <li key={l.to} className="min-w-[68px] flex-1">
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

      <div className="min-w-0 px-4 py-6 sm:px-8 lg:px-10 lg:py-8 lg:pb-16">
        {area.subscription.state === "PAUSED" && area.organization.status === "APPROVED" && (
          <Alert tone="warning" title={t("orgSub.pausedTitle")} className="mb-5">
            {area.role === "OWNER" ? (
              <Link to="/org/subscription" className="font-medium underline">
                {t("orgSub.pausedBodyOwner")}
              </Link>
            ) : (
              t("orgSub.pausedBodyManager")
            )}
          </Alert>
        )}
        {area.organization.status === "SUSPENDED" && (
          <Alert tone="warning" title={t("org.note.SUSPENDED_title")} className="mb-5">
            {area.organization.reviewNote && (
              <p>{t("pro.statusReason", { reason: area.organization.reviewNote })}</p>
            )}
            <p className="mt-1">{t("orgArea.suspendedBody")}</p>
          </Alert>
        )}
        <Outlet context={area} />
      </div>
    </div>
  );
}
