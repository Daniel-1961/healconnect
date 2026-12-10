// Warn before leaving a page with unsaved changes (review cause D): in-app links and closing the tab.
import { ConfirmDialog } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useBlocker } from "react-router-dom";

/** Returns a dialog element to render; it opens when the user tries to leave while `dirty` is true. */
export function useUnsavedChanges(dirty: boolean) {
  const { t } = useTranslation();
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  React.useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  return (
    <ConfirmDialog
      open={blocker.state === "blocked"}
      onOpenChange={(o) => !o && blocker.reset?.()}
      title={t("common.unsavedTitle")}
      description={t("common.unsavedBody")}
      confirmLabel={t("common.unsavedLeave")}
      cancelLabel={t("common.unsavedStay")}
      closeLabel={t("common.close")}
      tone="danger"
      onConfirm={() => blocker.proceed?.()}
    />
  );
}
