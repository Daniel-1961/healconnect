import { formatMoney } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ProBookingCard, type ProBooking } from "../../src/components/ProBookingCard";
import { Card, Empty, Loading, Screen, Text, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";

interface Dashboard {
  today: ProBooking[];
  upcoming: ProBooking[];
  earningsThisMonth: { ETB: number; USD: number };
  balance: { ETB: number; USD: number };
}

export default function ProToday() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["pro-dashboard"],
    queryFn: () => api.get<Dashboard>("/pro/dashboard"),
    refetchInterval: 60_000,
  });
  if (!q.data) return <Loading label={t("common.loading")} />;
  const d = q.data;
  return (
    <Screen>
      <Title>{t("pro.todaySessions")}</Title>
      {d.today.length === 0 ? (
        <Empty title={t("pro.noSessionsToday")} />
      ) : (
        d.today.map((b) => <ProBookingCard key={b.id} b={b} />)
      )}
      <Card>
        <Text muted size={14}>
          {t("pro.earningsMonth")}
        </Text>
        <Text weight="semibold" size={20}>
          {formatMoney(d.earningsThisMonth.ETB, "ETB")}
          {d.earningsThisMonth.USD > 0 ? ` · ${formatMoney(d.earningsThisMonth.USD, "USD")}` : ""}
        </Text>
      </Card>
      <Title>{t("pro.upcoming")}</Title>
      {d.upcoming.map((b) => (
        <ProBookingCard key={b.id} b={b} />
      ))}
    </Screen>
  );
}
