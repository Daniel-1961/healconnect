// In-app notification center (FR-22).
import { Button, Card, EmptyState, Skeleton } from "@healconnect/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BellOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { LoadError } from "../../components/Query";
import { useFormat } from "../../lib/format";
import { useNotifications } from "./hooks";

export default function NotificationsPage() {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const q = useNotifications();
  const readAll = useMutation({
    mutationFn: () => api.post("/notifications/read-all"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
  return (
    <div className="hc-container max-w-2xl py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-navy">{t("notifications.title")}</h1>
        {(q.data?.unread ?? 0) > 0 && (
          <Button variant="ghost" size="sm" onClick={() => readAll.mutate()}>
            {t("notifications.markAllRead")}
          </Button>
        )}
      </div>
      <Card className="mt-6 p-0">
        {q.isLoading && <Skeleton className="m-4 h-24" />}
        {q.isError && !q.data && <LoadError onRetry={q.refetch} />}
        {q.data?.items.length === 0 && <EmptyState icon={BellOff} title={t("notifications.empty")} />}
        <ul className="divide-y divide-line">
          {q.data?.items.map((n) => {
            const inner = (
              <div className="flex gap-3 p-4">
                <span
                  className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${n.readAt ? "bg-transparent" : "bg-teal"}`}
                  aria-hidden
                />
                <div>
                  <p className="font-semibold text-navy">{n.title}</p>
                  <p className="text-ink">{n.body}</p>
                  <p className="mt-1 text-xs text-ink-muted">{f.dateTime(n.createdAt)}</p>
                </div>
              </div>
            );
            return (
              <li key={n.id}>
                {n.link ? (
                  <Link
                    to={n.link}
                    className="block hover:bg-page"
                    onClick={() => void api.post(`/notifications/${n.id}/read`)}
                  >
                    {inner}
                  </Link>
                ) : (
                  inner
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
