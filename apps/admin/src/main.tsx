import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/noto-sans-ethiopic/400.css";
import "@healconnect/ui/styles.css";
import i18n from "./i18n";
import { Spinner, ToastProvider } from "@healconnect/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { Layout } from "./components/Layout";
import { RouteError } from "./components/RouteError";
import { AuthProvider } from "./lib/auth";

const lazy = (load: () => Promise<{ default: React.ComponentType }>) => {
  const C = React.lazy(load);
  return (
    <React.Suspense fallback={<Spinner label={i18n.t("common.loading")} className="py-24" />}>
      <C />
    </React.Suspense>
  );
};
const named = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => load().then((m) => ({ default: m[name] })));

const router = createBrowserRouter([
  { path: "/login", element: lazy(() => import("./pages/LoginPage")), errorElement: <RouteError /> },
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { path: "/", element: lazy(() => import("./pages/DashboardPage")) },
      {
        path: "/verification",
        element: named(() => import("./pages/ProfessionalsPages"), "VerificationPage"),
      },
      {
        path: "/professionals",
        element: named(() => import("./pages/ProfessionalsPages"), "ProfessionalsListPage"),
      },
      {
        path: "/professionals/:id",
        element: named(() => import("./pages/ProfessionalsPages"), "ProfessionalDetailPage"),
      },
      { path: "/payments", element: named(() => import("./pages/OperationsPages"), "PaymentsPage") },
      { path: "/bookings", element: named(() => import("./pages/OperationsPages"), "BookingsPage") },
      { path: "/clients", element: named(() => import("./pages/OperationsPages"), "ClientsPage") },
      { path: "/reviews", element: named(() => import("./pages/OperationsPages"), "ReviewsPage") },
      { path: "/support", element: lazy(() => import("./pages/SupportPage")) },
      { path: "/sponsors", element: named(() => import("./pages/SponsorPages"), "SponsorsAdminPage") },
      { path: "/sponsor", element: named(() => import("./pages/SponsorPages"), "SponsorPortalPage") },
      { path: "/content", element: lazy(() => import("./pages/ContentPage")) },
      {
        path: "/organizations",
        element: named(() => import("./pages/OrganizationPages"), "OrganizationsAdminPage"),
      },
      {
        path: "/organizations/:id",
        element: named(() => import("./pages/OrganizationPages"), "OrganizationDetailPage"),
      },
      {
        path: "/subscription-plans",
        element: named(() => import("./pages/SubscriptionPages"), "SubscriptionPlansPage"),
      },
      {
        path: "/subscription-invoices",
        element: named(() => import("./pages/SubscriptionPages"), "SubscriptionInvoicesPage"),
      },
      { path: "/facilities", element: named(() => import("./pages/FacilityPages"), "FacilitiesAdminPage") },
      { path: "/facility", element: named(() => import("./pages/FacilityPages"), "FacilityPortalPage") },
      { path: "/settings", element: named(() => import("./pages/SettingsAuditPages"), "SettingsPage") },
      { path: "/audit", element: named(() => import("./pages/SettingsAuditPages"), "AuditPage") },
    ],
  },
]);

const qc = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ToastProvider closeLabel={i18n.t("common.close")}>
          <RouterProvider router={router} />
        </ToastProvider>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
