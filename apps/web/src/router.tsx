import { Spinner } from "@healconnect/ui";
import * as React from "react";
import { createBrowserRouter, Navigate, Outlet, ScrollRestoration } from "react-router-dom";
import { CrisisProvider } from "./components/crisis-context";
import { AppLayout } from "./components/layout/AppLayout";
import { RequireAuth } from "./features/auth/RequireAuth";
import { OrgLayout } from "./features/org/OrgLayout";
import { ProLayout } from "./features/pro/ProLayout";
import i18n from "./i18n";
import { NotFoundPage } from "./pages/NotFoundPage";
import { RouteErrorPage } from "./pages/RouteErrorPage";

const MOCK_PAYMENTS = import.meta.env.DEV || import.meta.env.VITE_MOCK_PAYMENTS === "true";

// Pages are lazy-loaded to keep the first download small on 3G (Prompt 0 rule 10).
const lazy = (load: () => Promise<{ default: React.ComponentType }>) => {
  const C = React.lazy(load);
  return (
    <React.Suspense fallback={<Spinner label={i18n.t("common.loading")} className="py-24" />}>
      <C />
    </React.Suspense>
  );
};

function Root() {
  return (
    <CrisisProvider>
      <ScrollRestoration />
      <Outlet />
    </CrisisProvider>
  );
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    // Root failed: the crisis provider is gone with it, so the error page brings its own
    errorElement: (
      <CrisisProvider>
        <RouteErrorPage />
      </CrisisProvider>
    ),
    children: [
      {
        // Call screen: full screen, no header/footer
        path: "/session/:bookingId",
        element: (
          <RequireAuth roles={["CLIENT", "PROFESSIONAL"]}>
            {lazy(() => import("./features/session/SessionPage"))}
          </RequireAuth>
        ),
      },
      {
        element: <AppLayout />,
        errorElement: <RouteErrorPage />,
        children: [
          { path: "/", element: lazy(() => import("./pages/HomePage")) },
          { path: "/find", element: lazy(() => import("./features/discovery/FindPage")) },
          { path: "/professionals/:slug", element: lazy(() => import("./features/discovery/ProfilePage")) },
          {
            path: "/organizations",
            element: lazy(() =>
              import("./features/discovery/OrganizationPages").then((m) => ({
                default: m.OrganizationsPage,
              })),
            ),
          },
          {
            path: "/organizations/:slug/book",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() => import("./features/booking/OrgBookingPage"))}
              </RequireAuth>
            ),
          },
          {
            path: "/organizations/:slug",
            element: lazy(() =>
              import("./features/discovery/OrganizationPages").then((m) => ({ default: m.OrganizationPage })),
            ),
          },
          { path: "/sponsored", element: lazy(() => import("./features/sponsored/SponsoredPage")) },
          {
            path: "/self-help",
            element: lazy(() =>
              import("./features/selfhelp/SelfHelpPages").then((m) => ({ default: m.SelfHelpPage })),
            ),
          },
          {
            path: "/self-help/breathing",
            element: lazy(() =>
              import("./features/selfhelp/SelfHelpPages").then((m) => ({ default: m.BreathingPage })),
            ),
          },
          {
            path: "/self-help/results",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() => import("./features/selfhelp/CheckResultsPage"))}
              </RequireAuth>
            ),
          },
          {
            path: "/self-help/check/:tool",
            element: lazy(() =>
              import("./features/selfhelp/SelfHelpPages").then((m) => ({ default: m.SelfCheckPage })),
            ),
          },
          {
            path: "/self-help/:slug",
            element: lazy(() =>
              import("./features/selfhelp/SelfHelpPages").then((m) => ({ default: m.ArticlePage })),
            ),
          },
          {
            path: "/facilities",
            element: lazy(() =>
              import("./features/facilities/FacilitiesPages").then((m) => ({ default: m.FacilitiesPage })),
            ),
          },
          {
            path: "/facilities/:slug",
            element: lazy(() =>
              import("./features/facilities/FacilitiesPages").then((m) => ({ default: m.FacilityPage })),
            ),
          },
          {
            path: "/specializations",
            element: lazy(() =>
              import("./pages/InfoPages").then((m) => ({ default: m.SpecializationsPage })),
            ),
          },
          {
            path: "/how-it-works",
            element: lazy(() => import("./pages/InfoPages").then((m) => ({ default: m.HowItWorksPage }))),
          },
          {
            path: "/privacy",
            element: lazy(() => import("./pages/InfoPages").then((m) => ({ default: m.PrivacyPage }))),
          },
          {
            path: "/pro/apply",
            element: lazy(() => import("./features/pro/ProPages").then((m) => ({ default: m.ProApplyPage }))),
          },
          {
            path: "/pro",
            element: (
              <RequireAuth roles={["PROFESSIONAL"]}>
                <ProLayout />
              </RequireAuth>
            ),
            children: [
              {
                index: true,
                element: lazy(() =>
                  import("./features/pro/ProPages").then((m) => ({ default: m.ProDashboardPage })),
                ),
              },
              { path: "onboarding", element: lazy(() => import("./features/pro/OnboardingPage")) },
              {
                path: "bookings",
                element: lazy(() =>
                  import("./features/pro/ProBookingsEarnings").then((m) => ({ default: m.ProBookingsPage })),
                ),
              },
              { path: "bookings/:id", element: lazy(() => import("./features/pro/ProBookingPage")) },
              { path: "organization", element: lazy(() => import("./features/pro/ProOrganizationPage")) },
              {
                path: "earnings",
                element: lazy(() =>
                  import("./features/pro/ProBookingsEarnings").then((m) => ({ default: m.ProEarningsPage })),
                ),
              },
              {
                path: "availability",
                element: lazy(() =>
                  import("./features/pro/ProPages").then((m) => ({ default: m.ProCalendarPage })),
                ),
              },
              {
                path: "care",
                element: lazy(() =>
                  import("./features/pro/ProCarePages").then((m) => ({ default: m.ProCareListPage })),
                ),
              },
              {
                path: "care/new",
                element: lazy(() =>
                  import("./features/pro/ProCarePages").then((m) => ({ default: m.ProCarePlanEditPage })),
                ),
              },
              {
                path: "care/:id",
                element: lazy(() =>
                  import("./features/pro/ProCarePages").then((m) => ({ default: m.ProCarePlanPage })),
                ),
              },
              {
                path: "care/:id/edit",
                element: lazy(() =>
                  import("./features/pro/ProCarePages").then((m) => ({ default: m.ProCarePlanEditPage })),
                ),
              },
              // Old address, kept for bookmarks and sent messages
              { path: "calendar", element: <Navigate to="/pro/availability" replace /> },
            ],
          },
          // Organization area for the owner and managers; /org/join is the managers' invitation link
          { path: "/org/join", element: lazy(() => import("./features/org/OrgJoinPage")) },
          {
            path: "/org",
            element: (
              <RequireAuth roles={["PROFESSIONAL", "ORG_MANAGER"]}>
                <OrgLayout />
              </RequireAuth>
            ),
            children: [
              {
                index: true,
                element: lazy(() =>
                  import("./features/org/OrgPages").then((m) => ({ default: m.OrgOverviewPage })),
                ),
              },
              {
                path: "members",
                element: lazy(() =>
                  import("./features/org/OrgPages").then((m) => ({ default: m.OrgMembersPage })),
                ),
              },
              {
                path: "managers",
                element: lazy(() =>
                  import("./features/org/OrgPages").then((m) => ({ default: m.OrgManagersPage })),
                ),
              },
              { path: "bookings", element: lazy(() => import("./features/org/OrgBookingsPage")) },
              {
                path: "calendar",
                element: lazy(() =>
                  import("./features/org/OrgCalendarPages").then((m) => ({ default: m.OrgCalendarPage })),
                ),
              },
              {
                path: "prices",
                element: lazy(() =>
                  import("./features/org/OrgCalendarPages").then((m) => ({ default: m.OrgPricesPage })),
                ),
              },
              { path: "subscription", element: lazy(() => import("./features/org/OrgSubscriptionPage")) },
              {
                path: "earnings",
                element: lazy(() =>
                  import("./features/org/OrgMoneyPages").then((m) => ({ default: m.OrgEarningsPage })),
                ),
              },
              {
                path: "reviews",
                element: lazy(() =>
                  import("./features/org/OrgMoneyPages").then((m) => ({ default: m.OrgReviewsPage })),
                ),
              },
            ],
          },
          { path: "/book/:slug", element: lazy(() => import("./features/booking/BookingPage")) },
          {
            path: "/bookings",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() => import("./features/booking/MyBookingsPage"))}
              </RequireAuth>
            ),
          },
          {
            path: "/bookings/:id/confirmed",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() =>
                  import("./features/booking/PaymentPages").then((m) => ({
                    default: m.BookingConfirmedPage,
                  })),
                )}
              </RequireAuth>
            ),
          },
          {
            path: "/pay/return",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() =>
                  import("./features/booking/PaymentPages").then((m) => ({ default: m.PaymentReturnPage })),
                )}
              </RequireAuth>
            ),
          },
          // WEB-30: the test checkout only in development, or in builds made for mock payments
          ...(MOCK_PAYMENTS
            ? [
                {
                  path: "/pay/mock",
                  element: lazy(() =>
                    import("./features/booking/PaymentPages").then((m) => ({ default: m.MockCheckoutPage })),
                  ),
                },
              ]
            : []),
          { path: "/match", element: lazy(() => import("./features/matching/MatchPage")) },
          {
            path: "/care",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() =>
                  import("./features/careplans/ClientCarePages").then((m) => ({ default: m.MyCarePage })),
                )}
              </RequireAuth>
            ),
          },
          {
            path: "/care/:id",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() =>
                  import("./features/careplans/ClientCarePages").then((m) => ({ default: m.MyCarePlanPage })),
                )}
              </RequireAuth>
            ),
          },
          {
            path: "/saved",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() => import("./features/discovery/SavedPage"))}
              </RequireAuth>
            ),
          },
          {
            path: "/documents",
            element: (
              <RequireAuth roles={["CLIENT"]}>
                {lazy(() => import("./features/documents/DocumentsPage"))}
              </RequireAuth>
            ),
          },
          { path: "/verify/rx/:code", element: lazy(() => import("./features/documents/VerifyRxPage")) },
          { path: "/support", element: lazy(() => import("./features/support/SupportPage")) },
          {
            path: "/notifications",
            element: (
              <RequireAuth>{lazy(() => import("./features/notifications/NotificationsPage"))}</RequireAuth>
            ),
          },
          // WEB-30: the component gallery is for development only
          ...(import.meta.env.DEV
            ? [{ path: "/design", element: lazy(() => import("./pages/DesignPage")) }]
            : []),
          { path: "/login", element: lazy(() => import("./features/auth/LoginPage")) },
          { path: "/signup", element: lazy(() => import("./features/auth/SignupPage")) },
          { path: "/forgot-password", element: lazy(() => import("./features/auth/PasswordPages")) },
          {
            path: "/reset-password",
            element: lazy(() =>
              import("./features/auth/PasswordPages").then((m) => ({ default: m.ResetPasswordPage })),
            ),
          },
          {
            path: "/account",
            element: (
              <RequireAuth roles={["CLIENT", "PROFESSIONAL"]}>
                {lazy(() => import("./features/account/AccountPage"))}
              </RequireAuth>
            ),
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
