import { Spinner } from "@healconnect/ui";
import * as React from "react";
import { createBrowserRouter, Outlet, ScrollRestoration } from "react-router-dom";
import { CrisisProvider } from "./components/crisis-context";
import { AppLayout } from "./components/layout/AppLayout";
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
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
