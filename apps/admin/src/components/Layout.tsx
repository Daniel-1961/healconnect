import { LanguageSwitcher, Popover, Spinner, ThemeSwitcher, useTheme } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  BadgeCheck,
  BookOpen,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Globe,
  Heart,
  HeartHandshake,
  ClipboardList,
  CreditCard,
  LogOut,
  type LucideIcon,
  Moon,
  Network,
  PhoneCall,
  ReceiptText,
  Settings,
  Siren,
  Star,
  Stethoscope,
  Sun,
  Ticket,
  UserRound,
  UserSearch,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { api } from "../lib/api";
import { isAdmin, isFacilityAdmin, isSponsor, useAuth } from "../lib/auth";

export function Layout() {
  const { t, i18n } = useTranslation();
  const { user, ready, logout } = useAuth();
  const { resolved, setPreference } = useTheme();
  const location = useLocation();
  if (!ready) return <Spinner label={t("common.loading")} className="py-32" />;
  if (!user) return <Navigate to="/login" replace />;
  const isDark = resolved === "dark";
  const nextThemeLabel = isDark ? t("common.themeLight") : t("common.themeDark");
  const admin = isAdmin(user);
  // Facility admins only see their own facility
  if (isFacilityAdmin(user) && !location.pathname.startsWith("/facility"))
    return <Navigate to="/facility" replace />;
  if (user.role === "SUPPORT_AGENT" && location.pathname === "/") return <Navigate to="/support" replace />;
  // Sponsors only see their own portal
  if (isSponsor(user) && location.pathname !== "/sponsor") return <Navigate to="/sponsor" replace />;
  const supportTab = (search: string) => {
    const tab = new URLSearchParams(search).get("tab");
    return tab === "tickets" || tab === "calls" ? tab : "caller";
  };
  const facilityTab = (search: string) => {
    const tab = new URLSearchParams(search).get("tab");
    return tab === "staff" || tab === "details" ? tab : "bookings";
  };

  type NavItem = {
    to: string;
    end?: boolean;
    icon: LucideIcon;
    label: string;
    match?: (loc: { pathname: string; search: string }) => boolean;
  };

  const links: NavItem[] = isSponsor(user)
    ? []
    : isFacilityAdmin(user)
      ? [
          {
            to: "/facility?tab=bookings",
            icon: CalendarDays,
            label: t("admin.bookings"),
            match: (loc) => loc.pathname === "/facility" && facilityTab(loc.search) === "bookings",
          },
          {
            to: "/facility?tab=staff",
            icon: Users,
            label: t("facility.staffTab"),
            match: (loc) => loc.pathname === "/facility" && facilityTab(loc.search) === "staff",
          },
          {
            to: "/facility?tab=details",
            icon: Building2,
            label: t("facility.details"),
            match: (loc) => loc.pathname === "/facility" && facilityTab(loc.search) === "details",
          },
        ]
      : [
          ...(admin
            ? [
                { to: "/", end: true, icon: BarChart3, label: t("admin.dashboard") },
                { to: "/verification", icon: BadgeCheck, label: t("admin.verification") },
                { to: "/professionals", icon: Stethoscope, label: t("admin.professionals") },
                { to: "/organizations", icon: Network, label: t("orgAdmin.title") },
                { to: "/subscription-invoices", icon: ReceiptText, label: t("subAdmin.invoicesNav") },
                { to: "/payments", icon: CreditCard, label: t("admin.payments") },
                { to: "/bookings", icon: CalendarDays, label: t("admin.bookings") },
                { to: "/clients", icon: Users, label: t("admin.clients") },
                { to: "/reviews", icon: Star, label: t("admin.reviews") },
                { to: "/facilities", icon: Building2, label: t("facility.title") },
                { to: "/content", icon: BookOpen, label: t("cms.title") },
                { to: "/sponsors", icon: HeartHandshake, label: t("sponsor.title") },
              ]
            : []),
          {
            to: "/support?tab=caller",
            icon: UserSearch,
            label: t("cc.tabCaller"),
            match: (loc) => loc.pathname === "/support" && supportTab(loc.search) === "caller",
          },
          {
            to: "/support?tab=tickets",
            icon: Ticket,
            label: t("cc.tabTickets"),
            match: (loc) => loc.pathname === "/support" && supportTab(loc.search) === "tickets",
          },
          {
            to: "/support?tab=calls",
            icon: PhoneCall,
            label: t("cc.tabCalls"),
            match: (loc) => loc.pathname === "/support" && supportTab(loc.search) === "calls",
          },
          ...(admin
            ? [
                { to: "/settings", icon: Settings, label: t("admin.settings") },
                { to: "/audit", icon: ClipboardList, label: t("admin.audit") },
              ]
            : []),
        ];
  return (
    <div className="flex min-h-screen bg-page">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-white/10 bg-black/85 text-white backdrop-blur-md dark:bg-black/90 md:flex">
        {/* Sidebar Brand Header */}
        <div className="flex items-center gap-3 border-b border-white/10 px-5 py-5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-teal">
            <Heart className="h-5 w-5 fill-on-teal text-on-teal" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight text-white">{t("admin.title")}</p>
            <p className="truncate text-[11px] font-medium text-white/60">{t("brand")}</p>
          </div>
        </div>

        {/* Navigation Links */}
        {links.length > 0 ? (
          <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label={t("admin.title")}>
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) => {
                  const active = l.match ? l.match(location) : isActive;
                  return `group flex min-h-touch items-center justify-between gap-2 rounded-sm px-3.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-teal text-white shadow-sm"
                      : "text-white/80 hover:bg-white/10 hover:text-white"
                  }`;
                }}
              >
                {({ isActive }) => {
                  const active = l.match ? l.match(location) : isActive;
                  return (
                    <>
                      <span className="flex min-w-0 items-center gap-2.5">
                        <l.icon
                          className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-white/70 group-hover:text-white"}`}
                          aria-hidden
                        />
                        <span className="truncate">{l.label}</span>
                      </span>
                      {active && <ChevronRight className="h-4 w-4 shrink-0 text-white/85" aria-hidden />}
                    </>
                  );
                }}
              </NavLink>
            ))}
          </nav>
        ) : (
          <div className="flex-1" />
        )}

        {/* Bottom Controls & Account */}
        <div className="space-y-3 border-t border-white/10 bg-black/25 p-4">
          <div className="flex items-center gap-2">
            <label className="relative flex min-w-0 flex-1 items-center">
              <span className="sr-only">{t("nav.language")}</span>
              <Globe className="pointer-events-none absolute left-2.5 h-4 w-4 text-white/70" aria-hidden />
              <select
                value={i18n.language}
                onChange={(e) => void i18n.changeLanguage(e.target.value)}
                className="min-h-touch w-full appearance-none rounded-sm border border-white/15 bg-white/10 pl-8 pr-7 text-xs font-medium text-white transition-colors hover:border-teal focus:border-teal focus:outline-none [&>option]:bg-neutral-900 [&>option]:text-white"
              >
                <option value="am" lang="am">
                  አማርኛ
                </option>
                <option value="om" lang="om">
                  Afaan Oromoo
                </option>
                <option value="en" lang="en">
                  English
                </option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-white/70"
                aria-hidden
              />
            </label>
            <button
              type="button"
              onClick={() => setPreference(isDark ? "light" : "dark")}
              aria-label={`${t("common.theme")}: ${nextThemeLabel}`}
              title={`${t("common.theme")}: ${nextThemeLabel}`}
              aria-pressed={isDark}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm border border-white/15 bg-white/10 text-white transition-colors hover:border-teal hover:bg-white/20"
            >
              {isDark ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
            </button>
          </div>

          <div className="flex items-center gap-2.5 border-t border-white/10 pt-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#7AD3C8]">
              <UserRound className="h-4 w-4" aria-hidden />
            </span>
            <p className="min-w-0 flex-1 truncate text-xs font-medium text-white/85">{user.email}</p>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            className="flex min-h-touch w-full items-center justify-center gap-2 rounded-sm border border-white/15 bg-white/10 px-3 text-sm font-medium text-white transition-colors hover:bg-white/20"
          >
            <LogOut className="h-4 w-4" aria-hidden />
            {t("common.signOut")}
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        {/* Below 768 px there is no side bar: sign out, language and theme live in this menu (ADM-13) */}
        <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2 md:hidden">
          <span className="truncate font-bold text-navy">{t("admin.title")}</span>
          <Popover
            triggerClassName="inline-flex min-h-touch items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-sm font-semibold text-navy"
            trigger={
              <>
                <UserRound className="h-4 w-4" aria-hidden />
                {t("admin.accountMenu")}
              </>
            }
          >
            {(close) => (
              <div className="w-64 space-y-2">
                <p className="truncate px-1 text-xs text-ink-muted">{user.email}</p>
                <LanguageSwitcher
                  value={i18n.language}
                  onChange={(l) => void i18n.changeLanguage(l)}
                  label={t("nav.language")}
                />
                <ThemeSwitcher
                  label={t("common.theme")}
                  labels={{
                    light: t("common.themeLight"),
                    dark: t("common.themeDark"),
                    system: t("common.themeSystem"),
                  }}
                  className="w-full [&>button]:flex-1"
                />
                <button
                  type="button"
                  onClick={() => {
                    close();
                    void logout();
                  }}
                  className="flex min-h-touch w-full items-center gap-2 rounded-lg px-3 text-sm text-ink hover:bg-page"
                >
                  <LogOut className="h-4 w-4" aria-hidden />
                  {t("common.signOut")}
                </button>
              </div>
            )}
          </Popover>
        </div>
        {links.length > 0 && (
          <nav
            className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-2 py-2 md:hidden"
            aria-label={t("admin.title")}
          >
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.end}
                className={({ isActive }) => {
                  const active = l.match ? l.match(location) : isActive;
                  return `flex min-h-touch shrink-0 items-center rounded-lg px-3 text-sm ${active ? "bg-teal text-on-teal" : "text-ink"}`;
                }}
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
        )}
        {(admin || user.role === "SUPPORT_AGENT") && <SupportPulse />}
        <main className="w-full px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/**
 * Open and crisis ticket counts on every tab, and an alert for crisis tickets nobody has taken. It stays
 * until someone takes them (SAF-10, ADM-02). Polled, so it works on every page without a live connection.
 */
function SupportPulse() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["ticket-counts"],
    queryFn: () =>
      api.get<{ open: number; crisis: number; crisisUnassigned: number }>("/agent/tickets/counts"),
    refetchInterval: 20_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });
  const c = q.data;
  if (!c) return null;
  return (
    <div className="border-b border-line bg-surface">
      {c.crisisUnassigned > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 bg-danger px-4 py-2 text-sm font-semibold text-white"
        >
          <span className="flex items-center gap-2">
            <Siren className="h-4 w-4" aria-hidden />
            {t("admin.crisisAlert", { count: c.crisisUnassigned })}
          </span>
          <Link
            to="/support?tab=tickets"
            className="inline-flex min-h-touch items-center rounded-control bg-white px-3 text-danger"
          >
            {t("admin.crisisAlertAction")}
          </Link>
        </div>
      )}
      <div className="mx-auto flex max-w-7xl gap-4 px-4 py-1.5 text-sm sm:px-6">
        <Link
          to="/support?tab=tickets"
          className="inline-flex min-h-touch items-center text-ink hover:text-teal"
        >
          {t("admin.openTicketsCount", { count: c.open })}
        </Link>
        {c.crisis > 0 && (
          <Link
            to="/support?tab=tickets"
            className="inline-flex min-h-touch items-center font-semibold text-danger hover:underline"
          >
            {t("admin.crisisTicketsCount", { count: c.crisis })}
          </Link>
        )}
      </div>
    </div>
  );
}
