// Admin dashboard: cards and two simple charts (SVG, no heavy chart library).
import { fmtMoney } from "@healconnect/shared";
import { Card, ErrorState, Skeleton } from "@healconnect/ui";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

interface Stats {
  professionals: {
    total: number;
    active: number;
    pendingReview: number;
    telehealth: number;
    averageFeeEtb: number;
  };
  bookings: { today: number; week: number; completedSessions: number };
  revenue30d: { ETB: number; USD: number };
  commission30d: { ETB: number; USD: number };
  credited30d: { ETB: number; USD: number };
  failedOrPendingPayments7d: number;
  newClients7d: number;
  openTickets: number;
  openCrisisTickets: number;
  daily: { day: string; bookings: number; revenue: number }[];
}

export default function DashboardPage() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["admin-stats"],
    queryFn: () => api.get<Stats>("/admin/stats"),
    refetchInterval: 60_000,
  });
  if (q.isLoading)
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
    );
  if (!q.data)
    return (
      <ErrorState
        headingLevel={1}
        title={t("common.errorTitle")}
        description={t("common.errorBody")}
        retryLabel={t("common.retry")}
        onRetry={() => void q.refetch()}
      />
    );
  const s = q.data;
  const cards: { label: string; value: string | number; hint?: string; to?: string; tone?: "warn" }[] = [
    { label: t("admin.stats.totalPros"), value: s.professionals.total, to: "/professionals" },
    { label: t("admin.stats.activePros"), value: s.professionals.active },
    {
      label: t("admin.stats.pendingReview"),
      value: s.professionals.pendingReview,
      to: "/verification",
      tone: s.professionals.pendingReview ? "warn" : undefined,
    },
    { label: t("admin.stats.telehealth"), value: s.professionals.telehealth },
    { label: t("admin.stats.avgFee"), value: fmtMoney(s.professionals.averageFeeEtb, "ETB") },
    { label: t("admin.stats.bookingsToday"), value: s.bookings.today, to: "/bookings" },
    { label: t("admin.stats.bookingsWeek"), value: s.bookings.week },
    { label: t("admin.stats.completed"), value: s.bookings.completedSessions },
    {
      label: t("admin.stats.revenue"),
      value: `${fmtMoney(s.revenue30d.ETB, "ETB")}${s.revenue30d.USD ? ` + ${fmtMoney(s.revenue30d.USD, "USD")}` : ""}`,
      to: "/payments",
    },
    {
      label: t("admin.stats.commission"),
      value: `${fmtMoney(s.commission30d.ETB, "ETB")}${s.commission30d.USD ? ` + ${fmtMoney(s.commission30d.USD, "USD")}` : ""}`,
      hint: t("admin.stats.commissionHint", {
        amount: `${fmtMoney(s.credited30d.ETB, "ETB")}${s.credited30d.USD ? ` + ${fmtMoney(s.credited30d.USD, "USD")}` : ""}`,
      }),
    },
    {
      label: t("admin.stats.failedPayments"),
      value: s.failedOrPendingPayments7d,
      to: "/payments?status=FAILED,PENDING",
    },
    { label: t("admin.stats.newClients"), value: s.newClients7d, to: "/clients" },
    { label: t("admin.stats.openTickets"), value: s.openTickets, to: "/support" },
  ];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy">{t("admin.dashboard")}</h1>
      {s.openCrisisTickets > 0 && (
        <Link
          to="/support"
          className="flex items-center gap-3 rounded-card border border-danger/40 bg-danger-soft p-4 font-semibold text-danger"
        >
          <AlertTriangle className="h-5 w-5" aria-hidden />
          {t("admin.stats.crisisTickets")}: {s.openCrisisTickets}
        </Link>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => {
          const inner = (
            <Card className={`h-full p-4 ${c.tone === "warn" ? "border-warning/40" : ""}`}>
              <p className="text-sm text-ink-muted">{c.label}</p>
              <p className="mt-1 text-2xl font-bold text-navy">{c.value}</p>
              {c.hint && <p className="mt-1 text-xs text-ink-muted">{c.hint}</p>}
            </Card>
          );
          return c.to ? (
            <Link key={c.label} to={c.to} className="block rounded-card hover:shadow-lift">
              {inner}
            </Link>
          ) : (
            <div key={c.label}>{inner}</div>
          );
        })}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <BarChart
          title={t("admin.stats.chartBookings")}
          data={s.daily.map((d) => ({ label: d.day.slice(5), value: d.bookings }))}
        />
        <BarChart
          title={t("admin.stats.chartRevenue")}
          data={s.daily.map((d) => ({ label: d.day.slice(5), value: d.revenue }))}
        />
      </div>
    </div>
  );
}

function BarChart({ title, data }: { title: string; data: { label: string; value: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const w = 560;
  const h = 180;
  const bw = w / data.length;
  return (
    <Card>
      <h2 className="mb-3 font-semibold text-navy">{title}</h2>
      <svg viewBox={`0 0 ${w} ${h + 24}`} className="w-full" role="img" aria-label={title}>
        {data.map((d, i) => {
          const bh = (d.value / max) * h;
          return (
            <g key={d.label}>
              <rect
                x={i * bw + 4}
                y={h - bh}
                width={bw - 8}
                height={Math.max(bh, 1)}
                rx={4}
                className="fill-teal"
              >
                <title>{`${d.label}: ${d.value.toLocaleString()}`}</title>
              </rect>
              {i % 2 === 0 && (
                <text
                  x={i * bw + bw / 2}
                  y={h + 16}
                  textAnchor="middle"
                  className="fill-ink-muted text-[11px]"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </Card>
  );
}
