// In-app notification center (FR-22): compact scrollable modal from the header
// (unread pinned to the top, click any item for full detail view) and /notifications fallback.
import type { NotificationDto } from "@healconnect/shared";
import { Button, Dialog, EmptyState, Skeleton } from "@healconnect/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bell,
  BellOff,
  CalendarCheck,
  CheckCheck,
  ChevronRight,
  Clock,
  FileText,
  Info,
  MessageCircle,
  Star,
  Video,
  Wallet,
  X,
} from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { LoadError } from "../../components/Query";
import { api } from "../../lib/api";
import { useFormat } from "../../lib/format";
import { useSeo } from "../../lib/seo";
import { useNotifications } from "./hooks";

type EventTone = "teal" | "success" | "warning" | "danger" | "neutral";

const TONE_BOX: Record<EventTone, string> = {
  teal: "bg-teal-soft text-teal-dark",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-page text-ink-muted",
};

function eventMeta(event: string): {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tone: EventTone;
} {
  if (event === "session_starting") return { icon: Video, tone: "teal" };
  if (event === "reminder_24h" || event === "reminder_1h" || event === "hold_expiring")
    return { icon: Clock, tone: "warning" };
  if (event === "cancelled" || event === "declined" || event.endsWith("_rejected"))
    return { icon: AlertCircle, tone: "danger" };
  if (event === "refund_done" || event === "payout_paid") return { icon: Wallet, tone: "success" };
  if (event === "prescription_ready") return { icon: FileText, tone: "teal" };
  if (event === "review_received") return { icon: Star, tone: "warning" };
  if (event === "support_reply") return { icon: MessageCircle, tone: "teal" };
  if (event.endsWith("_approved")) return { icon: BadgeCheck, tone: "success" };
  if (event === "application_needs_info") return { icon: Info, tone: "warning" };
  if (event.startsWith("booking_") || event === "rescheduled" || event === "follow_up_due")
    return { icon: CalendarCheck, tone: "teal" };
  return { icon: Bell, tone: "neutral" };
}

export function NotificationsCenter({
  onClose,
  headingLevel = 2,
  inModal = false,
}: {
  onClose?: () => void;
  headingLevel?: 1 | 2;
  inModal?: boolean;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const q = useNotifications();

  // Always group unread notifications at the top while keeping newest-first order within each group
  const items = React.useMemo(() => {
    const raw = q.data?.items ?? [];
    return [...raw].sort((a, b) => {
      const aUnread = a.readAt ? 1 : 0;
      const bUnread = b.readAt ? 1 : 0;
      if (aUnread !== bUnread) return aUnread - bUnread;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [q.data?.items]);
  const unread = q.data?.unread ?? 0;

  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const markOne = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["notifications"] });
      qc.setQueryData<{ items: NotificationDto[]; unread: number }>(["notifications"], (old) => {
        if (!old) return old;
        let dec = 0;
        const next = old.items.map((n) => {
          if (n.id === id && !n.readAt) {
            dec = 1;
            return { ...n, readAt: new Date().toISOString() };
          }
          return n;
        });
        return { items: next, unread: Math.max(0, old.unread - dec) };
      });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const readAll = useMutation({
    mutationFn: () => api.post("/notifications/read-all"),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const openDetail = (n: NotificationDto) => {
    setSelectedId(n.id);
    if (!n.readAt) markOne.mutate(n.id);
  };

  const selected = selectedId ? (items.find((n) => n.id === selectedId) ?? null) : null;
  const Heading = headingLevel === 1 ? "h1" : "h2";

  return (
    <div className="flex flex-col">
      {/* Compact dark slate-navy header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#243E54] px-4 py-3.5 text-white dark:bg-[#162330]">
        <div className="flex min-w-0 items-center gap-2">
          {selected ? (
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label={t("common.back")}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
            </button>
          ) : (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-teal/25 text-[#7AD3C8]">
              <Bell className="h-4 w-4" aria-hidden />
            </span>
          )}
          <Heading className="truncate text-base font-bold tracking-tight text-white">
            {t("notifications.title")}
          </Heading>
          {unread > 0 && !selected && (
            <span className="shrink-0 rounded-full bg-teal px-2 py-0.5 text-[11px] font-semibold text-white">
              {unread}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {unread > 0 && !selected && (
            <button
              type="button"
              disabled={readAll.isPending}
              onClick={() => readAll.mutate()}
              className="inline-flex min-h-touch items-center gap-1 rounded-full border border-white/20 bg-white/10 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-60"
            >
              <CheckCheck className="h-3.5 w-3.5 text-[#7AD3C8]" aria-hidden />
              <span>{t("notifications.markAllRead")}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable body */}
      <div className={inModal ? "max-h-[min(65vh,480px)] overflow-y-auto" : "max-h-[70vh] overflow-y-auto"}>
        {q.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 rounded-none" />
            ))}
          </div>
        ) : q.isError && !q.data ? (
          <div className="p-5">
            <LoadError onRetry={q.refetch} />
          </div>
        ) : items.length === 0 ? (
          <div className="py-10">
            <EmptyState icon={BellOff} title={t("notifications.empty")} />
          </div>
        ) : selected ? (
          (() => {
            const { icon: Icon, tone } = eventMeta(selected.event);
            const isUnread = !selected.readAt;
            return (
              <div className="space-y-4 bg-page/30 p-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-sm ${TONE_BOX[tone]}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <div>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          isUnread
                            ? "bg-teal-soft text-teal-dark"
                            : "border border-line bg-surface text-ink-muted"
                        }`}
                      >
                        {isUnread ? t("notifications.unreadLabel") : t("notifications.readLabel")}
                      </span>
                      <p className="mt-0.5 text-xs text-ink-muted">{f.dateTime(selected.createdAt)}</p>
                    </div>
                  </div>
                </div>

                <h3 className="text-lg font-bold leading-snug text-navy">{selected.title}</h3>

                <div className="border border-line border-l-4 border-l-teal bg-surface p-4 shadow-soft">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{selected.body}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    className="rounded-full"
                    onClick={() => setSelectedId(null)}
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden />
                    {t("common.back")}
                  </Button>
                  {selected.link && (
                    <Button asChild size="sm" className="rounded-full px-5">
                      <Link to={selected.link} onClick={() => onClose?.()}>
                        {t("notifications.open")}
                        <ArrowRight className="h-4 w-4" aria-hidden />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            );
          })()
        ) : (
          <ul className="divide-y divide-line">
            {items.map((n) => {
              const isUnread = !n.readAt;
              const { icon: Icon, tone } = eventMeta(n.event);
              return (
                <li key={n.id}>
                  <button
                    type="button"
                    onClick={() => openDetail(n)}
                    className={`group flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-page/60 ${
                      isUnread
                        ? "border-l-4 border-l-teal bg-teal-soft/20"
                        : "border-l-4 border-l-transparent bg-surface"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm ${TONE_BOX[tone]}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`truncate text-sm ${
                            isUnread ? "font-bold text-navy" : "font-medium text-navy/85"
                          }`}
                        >
                          {n.title}
                        </p>
                        {isUnread && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-teal"
                            aria-label={t("notifications.unreadLabel")}
                          />
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-ink-muted">{n.body}</p>
                      <p className="mt-1 text-[11px] text-ink-muted/80">{f.dateTime(n.createdAt)}</p>
                    </div>

                    <ChevronRight
                      className="mt-2 h-4 w-4 shrink-0 text-ink-muted/60 transition-colors group-hover:text-teal"
                      aria-hidden
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function NotificationsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      hideHeader
      title={t("notifications.title")}
      closeLabel={t("common.close")}
      className="overflow-hidden rounded-none p-0 sm:max-w-lg sm:rounded-none"
    >
      <NotificationsCenter inModal onClose={() => onOpenChange(false)} />
    </Dialog>
  );
}

export default function NotificationsPage() {
  const { t } = useTranslation();
  useSeo(t("notifications.title"));
  return (
    <div className="hc-container max-w-xl py-8">
      <div className="border border-line bg-surface shadow-soft">
        <NotificationsCenter headingLevel={1} />
      </div>
    </div>
  );
}
