// Shown when a page crashes or fails to load (WEB-29): a translated message, Try again, Home, and the crisis
// button, which must never disappear. A failed page download after a new release is fixed by a reload.
import { Button, CrisisButton, ErrorState } from "@healconnect/ui";
import { useTranslation } from "react-i18next";
import { isRouteErrorResponse, Link, useRouteError } from "react-router-dom";
import { useCrisis } from "../components/crisis-context";
import { NotFoundPage } from "./NotFoundPage";

export function RouteErrorPage() {
  const { t } = useTranslation();
  const error = useRouteError();
  const openCrisis = useCrisis();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  if (import.meta.env.DEV) console.error(error);
  return (
    <main className="hc-container-narrow py-16">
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
      <CrisisButton label={t("crisis.button")} onClick={openCrisis} />
    </main>
  );
}
