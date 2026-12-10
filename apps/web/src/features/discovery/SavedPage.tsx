// Saved professionals (WEB-22). Reuses the search cards; unsave from the profile's heart.
import {
  Button,
  EmptyState,
  ErrorState,
  PageHeader,
  ProfessionalCard,
  ProfessionalCardSkeleton,
} from "@healconnect/ui";
import { Heart } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useSeo } from "../../lib/seo";
import { useFavorites } from "./favorites";
import { useCurrency, useProCardProps } from "./useProCard";

export default function SavedPage() {
  const { t } = useTranslation();
  useSeo(t("saved.title"));
  const q = useFavorites();
  const toCard = useProCardProps();
  const currency = useCurrency();
  return (
    <div className="hc-container py-6 sm:py-10">
      <PageHeader title={t("saved.title")} description={t("saved.body")} />
      {q.isError ? (
        <ErrorState
          headingLevel={2}
          title={t("common.errorTitle")}
          description={t("common.errorBody")}
          retryLabel={t("common.retry")}
          onRetry={() => void q.refetch()}
        />
      ) : q.isPending ? (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <li key={i}>
              <ProfessionalCardSkeleton />
            </li>
          ))}
        </ul>
      ) : q.data.length === 0 ? (
        <EmptyState
          headingLevel={2}
          icon={Heart}
          title={t("saved.emptyTitle")}
          description={t("saved.emptyBody")}
          action={
            <Button asChild>
              <Link to="/find">{t("saved.find")}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.map((p) => (
            <li key={p.id}>
              <ProfessionalCard {...toCard(p, currency)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
