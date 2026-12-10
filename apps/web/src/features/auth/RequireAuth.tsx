import type { Role } from "@healconnect/shared";
import { ErrorState, Spinner } from "@healconnect/ui";
import type * as React from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./auth-context";

export function RequireAuth({ roles, children }: { roles?: Role[]; children: React.ReactNode }) {
  const { user, ready, unreachable, retry } = useAuth();
  const location = useLocation();
  const { t } = useTranslation();
  if (!ready) return <Spinner label={t("common.loading")} className="py-24" />;
  // Could not reach the server: stay on this page with Try again, instead of the login page (WEB-20)
  if (!user && unreachable)
    return (
      <div className="hc-container max-w-xl py-16">
        <ErrorState
          headingLevel={1}
          title={t("auth.unreachableTitle")}
          description={t("auth.unreachableBody")}
          retryLabel={t("common.retry")}
          onRetry={retry}
        />
      </div>
    );
  if (!user)
    return <Navigate to={`/login?from=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
