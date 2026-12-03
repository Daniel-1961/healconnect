import type { Role } from "@healconnect/shared";
import { Spinner } from "@healconnect/ui";
import type * as React from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./auth-context";

export function RequireAuth({ roles, children }: { roles?: Role[]; children: React.ReactNode }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  const { t } = useTranslation();
  if (!ready) return <Spinner label={t("common.loading")} className="py-24" />;
  if (!user) return <Navigate to={`/login?from=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}
