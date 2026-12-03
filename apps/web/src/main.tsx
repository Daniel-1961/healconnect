import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/noto-sans-ethiopic/400.css";
import "@fontsource/noto-sans-ethiopic/600.css";
import "@healconnect/ui/styles.css";
import "./i18n";
import { ToastProvider } from "@healconnect/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";
import ReactDOM from "react-dom/client";
import { useTranslation } from "react-i18next";
import { RouterProvider } from "react-router-dom";
import { AuthProvider } from "./features/auth/auth-context";
import { router } from "./router";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
  },
});

function Providers({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  return <ToastProvider closeLabel={t("common.close")}>{children}</ToastProvider>;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Providers>
          <RouterProvider router={router} />
        </Providers>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>,
);
