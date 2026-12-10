// Saved professionals (WEB-22): one list, read by the profile heart and the Saved page.
import type { ProfessionalCardDto } from "@healconnect/shared";
import { useToast } from "@healconnect/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { useAuth } from "../auth/auth-context";

export function useFavorites() {
  const { user } = useAuth();
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: ["favorites", i18n.language],
    queryFn: () => api.get<ProfessionalCardDto[]>("/me/favorites"),
    enabled: user?.role === "CLIENT",
  });
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  const toast = useToast();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: ({ id, save }: { id: string; save: boolean }) =>
      save ? api.put(`/me/favorites/${id}`) : api.delete(`/me/favorites/${id}`),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["favorites"] });
      toast({ title: v.save ? t("profile.savedToast") : t("profile.removedToast"), tone: "success" });
    },
    onError: () =>
      toast({ title: t("common.errorTitle"), description: t("common.errorBody"), tone: "error" }),
  });
}
