import {
  Button,
  CrisisButton,
  Drawer,
  LanguageSwitcher,
  Popover,
  ThemeSwitcher,
  useTheme,
  useToast,
} from "@healconnect/ui";
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  FileText,
  Heart,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  UserRound,
  Wallet,
  HeartHandshake,
  ClipboardCheck,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AuthModalProvider, useAuthModal } from "../../features/auth/auth-modal";
import { useAuth } from "../../features/auth/auth-context";
import { useUnreadCount } from "../../features/notifications/hooks";
import i18n, { markLanguageChosen } from "../../i18n";
import { api } from "../../lib/api";
import { useCrisis } from "../crisis-context";
import { LanguageFirstVisit } from "./LanguageFirstVisit";

export function Logo({ inverted = false }: { inverted?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link
      to="/"
      className={`flex min-h-touch items-center gap-2 font-bold ${inverted ? "text-white" : "text-navy"}`}
      aria-label={t("nav.home")}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-control bg-teal">
        <Heart className="h-5 w-5 fill-on-teal text-on-teal" aria-hidden />
      </span>
      <span className="text-lg tracking-tight">{t("brand")}</span>
    </Link>
  );
}

export function useChangeLanguage() {
  const { user } = useAuth();
  return React.useCallback(
    (lng: string) => {
      void i18n.changeLanguage(lng);
      markLanguageChosen();
      if (user) void api.patch("/me/language", { language: lng }).catch(() => undefined);
    },
    [user],
  );
}

/** Portal pages hide the floating crisis button; client pages (including /professionals/…) never do (SAF-01). */
export function isPortalPath(pathname: string) {
  return (pathname === "/pro" || pathname.startsWith("/pro/")) && !pathname.startsWith("/pro/apply");
}

function useThemeLabels() {
  const { t } = useTranslation();
  return { light: t("common.themeLight"), dark: t("common.themeDark"), system: t("common.themeSystem") };
}

function useAccountLinks() {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!user) return [];
  return user.role === "PROFESSIONAL"
    ? [
        { to: "/pro", label: t("pro.dashboard"), icon: LayoutDashboard },
        { to: "/pro/bookings", label: t("pro.bookings"), icon: ClipboardList },
        { to: "/pro/care", label: t("care.nav"), icon: HeartHandshake },
        { to: "/pro/earnings", label: t("pro.earnings"), icon: Wallet },
        { to: "/pro/onboarding", label: t("pro.settings"), icon: Settings },
        { to: "/account", label: t("nav.account"), icon: UserRound },
      ]
    : [
        { to: "/bookings", label: t("nav.myBookings"), icon: CalendarDays },
        { to: "/care", label: t("care.client.title"), icon: HeartHandshake },
        { to: "/self-help/results", label: t("selfHelp.results.title"), icon: ClipboardCheck },
        { to: "/documents", label: t("nav.documents"), icon: FileText },
        { to: "/saved", label: t("nav.favorites"), icon: Heart },
        { to: "/account", label: t("nav.account"), icon: UserRound },
      ];
}

/** Log out, go home and say so (SAF-05). */
function useLogout() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { t } = useTranslation();
  return React.useCallback(async () => {
    await logout();
    navigate("/");
    toast({ title: t("common.loggedOut"), tone: "success" });
  }, [logout, navigate, toast, t]);
}

function ThemeToggleButton() {
  const { t } = useTranslation();
  const { resolved, setPreference } = useTheme();
  const isDark = resolved === "dark";
  const nextLabel = isDark ? t("common.themeLight") : t("common.themeDark");
  return (
    <button
      type="button"
      onClick={() => setPreference(isDark ? "light" : "dark")}
      aria-label={`${t("common.theme")}: ${nextLabel}`}
      title={`${t("common.theme")}: ${nextLabel}`}
      aria-pressed={isDark}
      className="flex h-11 w-11 items-center justify-center rounded-full text-navy transition-colors hover:bg-page"
    >
      {isDark ? <Sun className="h-5 w-5" aria-hidden /> : <Moon className="h-5 w-5" aria-hidden />}
    </button>
  );
}

function AccountMenu() {
  const { t } = useTranslation();
  const links = useAccountLinks();
  const themeLabels = useThemeLabels();
  const doLogout = useLogout();
  return (
    <Popover
      triggerClassName="inline-flex min-h-touch items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-sm font-semibold text-navy hover:bg-teal-soft"
      trigger={
        <>
          <UserRound className="h-4 w-4" aria-hidden />
          {t("nav.account")}
          <ChevronDown className="h-4 w-4 text-ink-muted" aria-hidden />
        </>
      }
    >
      {(close) => (
        <nav aria-label={t("nav.accountMenu")}>
          <ul className="space-y-0.5">
            {links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end
                  onClick={close}
                  className={({ isActive }) =>
                    `flex min-h-touch items-center gap-3 rounded-lg px-3 text-sm font-medium ${isActive ? "bg-teal-soft text-teal-dark" : "text-ink hover:bg-page"}`
                  }
                >
                  <l.icon className="h-4 w-4 text-ink-muted" aria-hidden />
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="my-2 border-t border-line" />
          <p className="px-3 pb-1 text-xs font-medium text-ink-muted">{t("common.theme")}</p>
          <ThemeSwitcher
            label={t("common.theme")}
            labels={themeLabels}
            className="w-full [&>button]:flex-1"
          />
          <div className="my-2 border-t border-line" />
          <button
            type="button"
            onClick={() => {
              close();
              void doLogout();
            }}
            className="flex min-h-touch w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-ink hover:bg-page"
          >
            <LogOut className="h-4 w-4 text-ink-muted" aria-hidden />
            {t("nav.logout")}
          </button>
        </nav>
      )}
    </Popover>
  );
}

export function AppLayout() {
  return (
    <AuthModalProvider>
      <AppLayoutInner />
    </AuthModalProvider>
  );
}

function AppLayoutInner() {
  const { t, i18n: i } = useTranslation();
  const { user } = useAuth();
  const { openLogin, openSignup } = useAuthModal();
  const openCrisis = useCrisis();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const location = useLocation();
  const changeLanguage = useChangeLanguage();
  const unread = useUnreadCount();
  const accountLinks = useAccountLinks();
  const themeLabels = useThemeLabels();
  const doLogout = useLogout();

  React.useEffect(() => setMenuOpen(false), [location.pathname]);

  const isPro = user?.role === "PROFESSIONAL";
  // Professionals get their own header links instead of the client ones (PRO-24)
  const links = isPro
    ? [
        { to: "/pro", label: t("pro.portal") },
        { to: "/support", label: t("nav.support") },
      ]
    : [
        { to: "/", label: t("nav.home") },
        { to: "/find", label: t("nav.find") },
        { to: "/match", label: t("nav.getMatched") },
        { to: "/how-it-works", label: t("nav.howItWorks") },
        { to: "/self-help", label: t("nav.selfHelp") },
      ];

  const isAuthRoute = location.pathname === "/login" || location.pathname === "/signup";
  const handleOpenLogin = () => {
    if (isAuthRoute) navigate("/login");
    else openLogin();
  };
  const handleOpenSignup = () => {
    if (isAuthRoute) navigate("/signup");
    else openSignup();
  };

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:p-3"
      >
        {t("nav.skipToContent")}
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="hc-container flex h-16 items-center justify-between gap-3">
          <Logo />
          <nav className="hidden items-center gap-1 lg:flex" aria-label={t("nav.mainMenu")}>
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end={l.to === "/"}
                className={({ isActive }) =>
                  `inline-flex min-h-touch items-center rounded-lg px-3 text-sm font-medium ${isActive ? "bg-teal-soft text-teal-dark" : "text-ink hover:bg-page"}`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <div className="hidden sm:block">
              <LanguageSwitcher value={i.language} onChange={changeLanguage} label={t("nav.language")} />
            </div>
            <ThemeToggleButton />
            {user ? (
              <>
                <Link
                  to="/notifications"
                  className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-page"
                  aria-label={unread > 0 ? `${t("nav.notifications")} (${unread})` : t("nav.notifications")}
                >
                  <Bell className="h-5 w-5 text-navy" aria-hidden />
                  {unread > 0 && (
                    <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-teal" aria-hidden />
                  )}
                </Link>
                <div className="hidden sm:block">
                  <AccountMenu />
                </div>
              </>
            ) : (
              // Phones too: "Log in" stays in the header (WEB-31)
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleOpenSignup}
                  className="hidden min-h-touch items-center rounded-full px-3 text-sm font-medium text-ink transition-colors hover:bg-page hover:text-navy sm:inline-flex"
                >
                  {t("nav.signup")}
                </button>
                <Button type="button" size="sm" onClick={handleOpenLogin} className="rounded-full px-4">
                  {t("nav.login")}
                </Button>
              </div>
            )}
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-page lg:hidden"
              aria-label={t("nav.menu")}
              onClick={() => setMenuOpen(true)}
            >
              <Menu className="h-6 w-6 text-navy" aria-hidden />
            </button>
          </div>
        </div>
      </header>

      <Drawer
        open={menuOpen}
        onOpenChange={setMenuOpen}
        title={t("nav.menu")}
        closeLabel={t("common.close")}
        side="right"
      >
        {/* Language first: someone who cannot read the current language must find it (WEB-31) */}
        <LanguageSwitcher value={i.language} onChange={changeLanguage} label={t("nav.language")} />
        <nav className="mt-4 flex flex-col gap-1" aria-label={t("nav.menu")}>
          {[
            ...(isPro ? [{ to: "/", label: t("nav.home") }] : []),
            ...links,
            ...(isPro ? [] : [{ to: "/support", label: t("nav.support") }]),
            ...(user ? [] : [{ to: "/pro/apply", label: t("nav.forProfessionals") }]),
          ].map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end
              className="flex min-h-[48px] items-center rounded-lg px-3 text-base font-medium text-ink hover:bg-page"
            >
              {l.label}
            </NavLink>
          ))}
          {!user && (
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-line pt-3">
              <Button
                type="button"
                variant="secondary"
                className="rounded-full"
                onClick={() => {
                  setMenuOpen(false);
                  handleOpenLogin();
                }}
              >
                {t("nav.login")}
              </Button>
              <Button
                type="button"
                className="rounded-full"
                onClick={() => {
                  setMenuOpen(false);
                  handleOpenSignup();
                }}
              >
                {t("nav.signup")}
              </Button>
            </div>
          )}
        </nav>
        {user && (
          <div className="mt-4 border-t border-line pt-4">
            <p className="px-3 pb-1 text-sm font-medium text-ink-muted">{t("nav.accountSection")}</p>
            <nav className="flex flex-col gap-1" aria-label={t("nav.accountMenu")}>
              {accountLinks.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  end
                  className="flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-base font-medium text-ink hover:bg-page"
                >
                  <l.icon className="h-5 w-5 text-ink-muted" aria-hidden />
                  {l.label}
                </NavLink>
              ))}
            </nav>
          </div>
        )}
        <div className="mt-4 border-t border-line pt-4">
          <p className="px-3 pb-2 text-sm font-medium text-ink-muted">{t("common.theme")}</p>
          <ThemeSwitcher
            label={t("common.theme")}
            labels={themeLabels}
            className="w-full [&>button]:flex-1"
          />
        </div>
        {user && (
          <Button variant="secondary" block className="mt-6" onClick={() => void doLogout()}>
            <LogOut className="h-4 w-4" aria-hidden />
            {t("nav.logout")}
          </Button>
        )}
      </Drawer>

      <main id="main" className="flex-1">
        <Outlet />
      </main>

      <Footer />
      {/* FR-25: on every client page; only the professional portal itself has no floating button */}
      {!isPortalPath(location.pathname) && <CrisisButton label={t("crisis.button")} onClick={openCrisis} />}
      <LanguageFirstVisit />
    </div>
  );
}

function Footer() {
  const { t } = useTranslation();
  return (
    <footer className="mt-10 border-t-2 border-teal bg-[#122536] pb-20 pt-6 text-white dark:bg-[#080E14] sm:pb-5 sm:pt-6">
      <div className="hc-container">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
            <Logo inverted />
            <p className="max-w-sm text-xs text-white/70 sm:text-sm">{t("footer.tagline")}</p>
          </div>
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-0.5 text-sm">
            <li>
              <Link
                className="inline-flex min-h-touch items-center text-white/85 transition-colors hover:text-white"
                to="/how-it-works"
              >
                {t("nav.howItWorks")}
              </Link>
            </li>
            <li>
              <Link
                className="inline-flex min-h-touch items-center text-white/85 transition-colors hover:text-white"
                to="/sponsored"
              >
                {t("sponsor.title")}
              </Link>
            </li>
            <li>
              <Link
                className="inline-flex min-h-touch items-center text-white/85 transition-colors hover:text-white"
                to="/facilities"
              >
                {t("facility.title")}
              </Link>
            </li>
            <li>
              <Link
                className="inline-flex min-h-touch items-center text-white/85 transition-colors hover:text-white"
                to="/specializations"
              >
                {t("specsPage.title")}
              </Link>
            </li>
            <li>
              <Link
                className="inline-flex min-h-touch items-center text-white/85 transition-colors hover:text-white"
                to="/pro/apply"
              >
                {t("nav.forProfessionals")}
              </Link>
            </li>
          </ul>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-white/15 pt-2 text-xs text-white/70">
          <p>{t("footer.rights", { year: new Date().getFullYear() })}</p>
          <ul className="flex items-center gap-5">
            <li>
              <Link
                className="inline-flex min-h-touch items-center text-white/80 transition-colors hover:text-white"
                to="/privacy"
              >
                {t("footer.privacy")}
              </Link>
            </li>
            <li>
              <Link
                className="inline-flex min-h-touch items-center text-white/80 transition-colors hover:text-white"
                to="/support"
              >
                {t("footer.contact")}
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
