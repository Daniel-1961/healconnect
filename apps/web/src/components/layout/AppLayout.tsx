import { Button, CrisisButton, Drawer, LanguageSwitcher } from "@healconnect/ui";
import { Bell, Heart, Menu, UserRound } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../../features/auth/auth-context";
import { useUnreadCount } from "../../features/notifications/hooks";
import i18n, { markLanguageChosen } from "../../i18n";
import { api } from "../../lib/api";
import { useCrisis } from "../crisis-context";
import { LanguageFirstVisit } from "./LanguageFirstVisit";

export function Logo() {
  const { t } = useTranslation();
  return (
    <Link
      to="/"
      className="flex min-h-touch items-center gap-2 font-bold text-navy"
      aria-label={t("nav.home")}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-teal">
        <Heart className="h-5 w-5 fill-white text-white" aria-hidden />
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

export function AppLayout() {
  const { t, i18n: i } = useTranslation();
  const { user } = useAuth();
  const openCrisis = useCrisis();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const location = useLocation();
  const changeLanguage = useChangeLanguage();
  const unread = useUnreadCount();

  React.useEffect(() => setMenuOpen(false), [location.pathname]);

  const isPro = user?.role === "PROFESSIONAL";
  const links = [
    { to: "/find", label: t("nav.find") },
    { to: "/match", label: t("nav.getMatched") },
    { to: "/how-it-works", label: t("nav.howItWorks") },
    { to: "/self-help", label: t("nav.selfHelp") },
  ];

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
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-teal-soft text-teal-dark" : "text-ink hover:bg-page"}`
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
            {user ? (
              <>
                <Link
                  to="/notifications"
                  className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-page"
                  aria-label={t("nav.notifications")}
                >
                  <Bell className="h-5 w-5 text-navy" aria-hidden />
                  {unread > 0 && (
                    <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-teal" aria-hidden />
                  )}
                </Link>
                <Button asChild variant="secondary" size="sm" className="hidden sm:inline-flex">
                  <Link to={isPro ? "/pro" : "/bookings"}>
                    <UserRound className="h-4 w-4" aria-hidden />
                    {isPro ? t("pro.portal") : t("nav.myBookings")}
                  </Link>
                </Button>
              </>
            ) : (
              <Button asChild size="sm" className="hidden sm:inline-flex">
                <Link to="/login">{t("nav.login")}</Link>
              </Button>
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
        <nav className="flex flex-col gap-1" aria-label="Mobile">
          {[
            { to: "/", label: t("nav.home") },
            ...links,
            ...(user
              ? isPro
                ? [{ to: "/pro", label: t("pro.portal") }]
                : [
                    { to: "/bookings", label: t("nav.myBookings") },
                    { to: "/documents", label: t("nav.documents") },
                    { to: "/account", label: t("nav.account") },
                  ]
              : [
                  { to: "/login", label: t("nav.login") },
                  { to: "/signup", label: t("nav.signup") },
                ]),
            { to: "/support", label: t("nav.support") },
            { to: "/pro/apply", label: t("nav.forProfessionals") },
          ].map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              className="flex min-h-[48px] items-center rounded-lg px-3 text-base font-medium text-ink hover:bg-page"
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-6">
          <LanguageSwitcher value={i.language} onChange={changeLanguage} label={t("nav.language")} />
        </div>
      </Drawer>

      <main id="main" className="flex-1">
        <Outlet />
      </main>

      <Footer />
      {/* FR-25: visible on every client page (the professional portal has its own help link in support) */}
      {!location.pathname.startsWith("/pro") && (
        <CrisisButton label={t("crisis.button")} onClick={openCrisis} />
      )}
      <LanguageFirstVisit />
    </div>
  );
}

function Footer() {
  const { t } = useTranslation();
  return (
    <footer className="mt-16 border-t border-line bg-surface pb-24 pt-10 sm:pb-10">
      <div className="hc-container grid gap-8 sm:grid-cols-3">
        <div>
          <Logo />
          <p className="mt-2 max-w-xs text-sm text-ink-muted">{t("footer.tagline")}</p>
        </div>
        <ul className="space-y-0.5 text-sm">
          <li>
            <Link
              className="inline-flex min-h-touch items-center text-ink hover:text-teal"
              to="/how-it-works"
            >
              {t("nav.howItWorks")}
            </Link>
          </li>
          <li>
            <Link className="inline-flex min-h-touch items-center text-ink hover:text-teal" to="/sponsored">
              {t("sponsor.title")}
            </Link>
          </li>
          <li>
            <Link className="inline-flex min-h-touch items-center text-ink hover:text-teal" to="/facilities">
              {t("facility.title")}
            </Link>
          </li>
          <li>
            <Link
              className="inline-flex min-h-touch items-center text-ink hover:text-teal"
              to="/specializations"
            >
              {t("specsPage.title")}
            </Link>
          </li>
          <li>
            <Link className="inline-flex min-h-touch items-center text-ink hover:text-teal" to="/pro/apply">
              {t("nav.forProfessionals")}
            </Link>
          </li>
        </ul>
        <ul className="space-y-0.5 text-sm">
          <li>
            <Link className="inline-flex min-h-touch items-center text-ink hover:text-teal" to="/privacy">
              {t("footer.privacy")}
            </Link>
          </li>
          <li>
            <Link className="inline-flex min-h-touch items-center text-ink hover:text-teal" to="/support">
              {t("footer.contact")}
            </Link>
          </li>
          <li className="text-ink-muted">{t("footer.rights", { year: new Date().getFullYear() })}</li>
        </ul>
      </div>
    </footer>
  );
}
