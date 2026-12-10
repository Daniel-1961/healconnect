// Shown when a console page crashes or fails to load (part of ADM-07): translated message, Try again, Home.
import { Button, ErrorState } from "@healconnect/ui";
import { useTranslation } from "react-i18next";
import { Link, useRouteError } from "react-router-dom";

export function RouteError() {
  const { t } = useTranslation();
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);
  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <ErrorState
        headingLevel={1}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => window.location.reload()}
        action={
          <Button asChild variant="ghost">
            <Link to="/" reloadDocument>
              {t("common.goHome")}
            </Link>
          </Button>
        }
      />
    </main>
  );
}
