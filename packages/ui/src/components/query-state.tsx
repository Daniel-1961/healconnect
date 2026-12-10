// One component for the four states of loaded data (plan 0.6): loading, error with "Try again", empty with
// its own text, or the content. A screen can no longer forget a state, and a failed load never looks empty.
// It takes any object shaped like a TanStack Query result, so the kit does not depend on the library.
import type { LucideIcon } from "lucide-react";
import * as React from "react";
import { EmptyState, ErrorState, Skeleton } from "./display";

export interface QueryLike<T> {
  data: T | undefined;
  isLoading: boolean;
  isError: boolean;
  refetch: () => unknown;
}

export interface QueryStateLabels {
  loading: string;
  errorTitle: string;
  errorBody: string;
  retry: string;
}

export interface QueryEmpty {
  title: string;
  description?: string;
  icon?: LucideIcon;
  action?: React.ReactNode;
}

export interface QueryStateProps<T> {
  query: QueryLike<T>;
  labels: QueryStateLabels;
  children: (data: T) => React.ReactNode;
  /** When the data counts as empty. Default: an empty array. */
  isEmpty?: (data: T) => boolean;
  /** Without it, empty data goes to `children`. */
  empty?: QueryEmpty;
  /** Placeholder while loading. Default: a grey block. */
  loading?: React.ReactNode;
  /** Heading level of the empty and error titles: 2 under a page title (default), 3 inside a card. */
  headingLevel?: 1 | 2 | 3;
  className?: string;
}

const defaultIsEmpty = (d: unknown) => Array.isArray(d) && d.length === 0;

export function QueryState<T>({
  query,
  labels,
  children,
  isEmpty = defaultIsEmpty,
  empty,
  loading,
  headingLevel = 2,
  className,
}: QueryStateProps<T>) {
  if (query.isLoading)
    return (
      <div role="status" className={className}>
        <span className="sr-only">{labels.loading}</span>
        {loading ?? <Skeleton className="h-32" />}
      </div>
    );
  // A failed refresh with data still on screen keeps the data; only a failed first load shows the error.
  if (query.data === undefined)
    return query.isError ? (
      <ErrorState
        className={className}
        headingLevel={headingLevel}
        title={labels.errorTitle}
        description={labels.errorBody}
        retryLabel={labels.retry}
        onRetry={() => void query.refetch()}
      />
    ) : null;
  if (empty && isEmpty(query.data))
    return (
      <EmptyState
        className={className}
        headingLevel={headingLevel}
        icon={empty.icon}
        title={empty.title}
        description={empty.description}
        action={empty.action}
      />
    );
  return <>{children(query.data)}</>;
}
