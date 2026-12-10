// Data-dense but readable table with loading, empty and error states and pagination (Prompt 11).
import { Button, EmptyState, ErrorState, Skeleton } from "@healconnect/ui";
import type * as React from "react";
import { useTranslation } from "react-i18next";

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  loading,
  error,
  onRetry,
  emptyTitle,
  page,
  total,
  pageSize,
  onPage,
  onRowClick,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  page?: number;
  total?: number;
  pageSize?: number;
  onPage?: (p: number) => void;
  onRowClick?: (row: T) => void;
}) {
  const { t } = useTranslation();
  const pages = total && pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  // A failed refresh keeps the rows on screen; only a failed first load shows the error.
  if (error && !rows)
    return (
      <ErrorState
        headingLevel={2}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={onRetry}
        className="hc-card"
      />
    );
  return (
    <div className="hc-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-page text-xs uppercase tracking-wide text-ink-muted">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`px-4 py-3 font-semibold ${c.className ?? ""}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading &&
              Array.from({ length: 5 }, (_, i) => (
                <tr key={i}>
                  <td colSpan={columns.length} className="px-4 py-3">
                    <Skeleton className="h-5" />
                  </td>
                </tr>
              ))}
            {!loading &&
              rows?.map((r) => (
                <tr
                  key={r.id}
                  className={onRowClick ? "cursor-pointer hover:bg-teal-soft/50" : ""}
                  onClick={onRowClick ? () => onRowClick(r) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={onRowClick ? (e) => e.key === "Enter" && onRowClick(r) : undefined}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`px-4 py-3 align-middle ${c.className ?? ""}`}>
                      {c.render(r)}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {!loading && rows?.length === 0 && (
        <EmptyState title={emptyTitle ?? t("notifications.empty")} className="py-10" />
      )}
      {onPage && pages > 1 && (
        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
          <span className="text-ink-muted">{t("admin.pageOf", { page, pages })}</span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={(page ?? 1) <= 1}
              onClick={() => onPage((page ?? 1) - 1)}
            >
              {t("admin.previous")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={(page ?? 1) >= pages}
              onClick={() => onPage((page ?? 1) + 1)}
            >
              {t("admin.next")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export const fmtDate = (d: string | Date) =>
  new Date(d).toLocaleString("en-GB", {
    timeZone: "Africa/Addis_Ababa",
    dateStyle: "medium",
    timeStyle: "short",
  });
