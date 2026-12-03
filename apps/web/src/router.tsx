import { Spinner } from "@healconnect/ui";
import * as React from "react";
import { createBrowserRouter, Outlet, ScrollRestoration } from "react-router-dom";
import { CrisisProvider } from "./components/crisis-context";
import { AppLayout } from "./components/layout/AppLayout";
import { RequireAuth } from "./features/auth/RequireAuth";
import { NotFoundPage } from "./pages/NotFoundPage";

// Pages are lazy-loaded to keep the first download small on 3G (Prompt 0 rule 10).
const lazy = (load: () => Promise<{ default: React.ComponentType }>) => {
  const C = React.lazy(load);
  return (
    <React.Suspense fallback={<Spinner label="Loading" className="py-24" />}>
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
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: lazy(() => import("./pages/HomePage")) },
          { path: "/design", element: lazy(() => import("./pages/DesignPage")) },
          { path: "/login", element: lazy(() => import("./features/auth/LoginPage")) },
          { path: "/signup", element: lazy(() => import("./features/auth/SignupPage")) },
          { path: "/forgot-password", element: lazy(() => import("./features/auth/PasswordPages")) },
          {
            path: "/reset-password",
            element: lazy(() => import("./features/auth/PasswordPages").then((m) => ({ default: m.ResetPasswordPage }))),
          },
          { path: "/account", element: <RequireAuth roles={["CLIENT"]}>{lazy(() => import("./features/account/AccountPage"))}</RequireAuth> },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
