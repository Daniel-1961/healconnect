import { LanguageSwitcher, Spinner, ThemeSwitcher } from "@healconnect/ui";
import {
  BarChart3,
  BadgeCheck,
  BookOpen,
  Building2,
  CalendarDays,
  HeartHandshake,
  ClipboardList,
  CreditCard,
  Headphones,
  LogOut,
  Settings,
  Star,
  Stethoscope,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { isAdmin, isFacilityAdmin, isSponsor, useAuth } from "../lib/auth";

export function Layout() {
  const { t, i18n } = useTranslation();
  const { user, ready, logout } = useAuth();
  const location = useLocation();
  if (!ready) return <Spinner label={t("common.loading")} className="py-32" />;
  if (!user) return <Navigate to="/login" replace />;
  const admin = isAdmin(user);
  // Facility admins only see their own facility
  if (isFacilityAdmin(user) && !location.pathname.startsWith("/facility"))
    return <Navigate to="/facility" replace />;
  if (user.role === "SUPPORT_AGENT" && location.pathname === "/") return <Navigate to="/support" replace />;
  // Sponsors only see their own portal
  if (isSponsor(user) && location.pathname !== "/sponsor") return <Navigate to="/sponsor" replace />;
  const links = isSponsor(user)
    ? [{ to: "/sponsor", end: false, icon: HeartHandshake, label: t("sponsorAdmin.portal") }]
    : isFacilityAdmin(user)
      ? [{ to: "/facility", end: false, icon: Building2, label: t("facility.myFacility") }]
      : [
          ...(admin
            ? [
                { to: "/", end: true, icon: BarChart3, label: t("admin.dashboard") },
                { to: "/verification", icon: BadgeCheck, label: t("admin.verification") },
                { to: "/professionals", icon: Stethoscope, label: t("admin.professionals") },
                { to: "/payments", icon: CreditCard, label: t("admin.payments") },
                { to: "/bookings", icon: CalendarDays, label: t("admin.bookings") },
                { to: "/clients", icon: Users, label: t("admin.clients") },
                { to: "/reviews", icon: Star, label: t("admin.reviews") },
                { to: "/facilities", icon: Building2, label: t("facility.title") },
                { to: "/content", icon: BookOpen, label: t("cms.title") },
                { to: "/sponsors", icon: HeartHandshake, label: t("sponsor.title") },
              ]
            : []),
          { to: "/support", icon: Headphones, label: t("admin.callCenter") },
          ...(admin
            ? [
                { to: "/settings", icon: Settings, label: t("admin.settings") },
                { to: "/audit", icon: ClipboardList, label: t("admin.audit") },
              ]
            : []),
        ];
  return (
    <div className="flex min-h-screen bg-page">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-surface md:flex">
        <div className="px-5 py-5 text-lg font-bold text-navy">{t("admin.title")}</div>
        <nav className="flex-1 space-y-0.5 px-3" aria-label="Admin">
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) =>
                `flex min-h-touch items-center gap-2.5 rounded-lg px-3 text-sm font-medium ${isActive ? "bg-teal text-on-teal" : "text-ink hover:bg-page"}`
              }
            >
              <l.icon className="h-4 w-4" aria-hidden />
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-2 border-t border-line p-3">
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
          <p className="truncate px-1 text-xs text-ink-muted">{user.email}</p>
          <button
            type="button"
            onClick={() => void logout()}
            className="flex min-h-touch w-full items-center gap-2 rounded-lg px-3 text-sm text-ink hover:bg-page"
          >
            <LogOut className="h-4 w-4" aria-hidden />
            {t("common.signOut")}
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <nav
          className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-2 py-2 md:hidden"
          aria-label="Admin mobile"
        >
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) =>
                `flex min-h-touch shrink-0 items-center rounded-lg px-3 text-sm ${isActive ? "bg-teal text-on-teal" : "text-ink"}`
              }
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
        <main className="mx-auto max-w-7xl p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
