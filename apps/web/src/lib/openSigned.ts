import { useToast } from "@healconnect/ui";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { api } from "./api";
import { apiErrorMessage } from "./forms";

/**
 * Open a file through its 5-minute signed link. The tab opens first (popup blockers); when the link cannot
 * be had, the blank tab is closed again and the reason shown (SES-11).
 */
export function useOpenSigned() {
  const { t } = useTranslation();
  const toast = useToast();
  return React.useCallback(
    async (path: string) => {
      const w = window.open("", "_blank");
      try {
        const { url } = await api.get<{ url: string }>(path);
        if (w) w.location.href = url;
        else window.location.assign(url);
      } catch (e) {
        w?.close();
        toast({ title: apiErrorMessage(t, e), tone: "error" });
      }
    },
    [t, toast],
  );
}
