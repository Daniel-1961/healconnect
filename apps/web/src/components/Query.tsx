// The kit's QueryState with the website's translated labels (plan 0.6). Use it for every loaded list or page:
//   <Query q={bookings} empty={{ title: t("bookings.emptyUpcoming") }}>{(rows) => …}</Query>
import { ErrorState, QueryState, type QueryStateProps } from "@healconnect/ui";
import { useTranslation } from "react-i18next";

export function Query<T>({
  q,
  ...rest
}: Omit<QueryStateProps<T>, "labels" | "query"> & { q: QueryStateProps<T>["query"] }) {
  const { t } = useTranslation();
  return (
    <QueryState
      query={q}
      labels={{
        loading: t("common.loading"),
        errorTitle: t("common.errorTitle"),
        errorBody: t("common.errorBody"),
        retry: t("common.retry"),
      }}
      {...rest}
    />
  );
}

/** The failed-load block on its own, for screens with their own loading branch. */
export function LoadError({
  onRetry,
  headingLevel = 2,
}: {
  onRetry: () => unknown;
  headingLevel?: 1 | 2 | 3;
}) {
  const { t } = useTranslation();
  return (
    <ErrorState
      headingLevel={headingLevel}
      title={t("common.errorTitle")}
      description={t("common.errorBody")}
      retryLabel={t("common.retry")}
      onRetry={() => void onRetry()}
    />
  );
}
