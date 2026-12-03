import { formatMoney } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Card, Loading, Row, Screen, Text, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";

interface Earnings {
  balance: { ETB: number; USD: number };
  ledger: { id: string; amount: number; currency: "ETB" | "USD"; description: string; createdAt: string }[];
  payouts: { id: string; amount: number; currency: "ETB" | "USD"; status: string; createdAt: string }[];
}

export default function ProEarnings() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ["pro-earnings"], queryFn: () => api.get<Earnings>("/pro/earnings") });
  if (!q.data) return <Loading label={t("common.loading")} />;
  const e = q.data;
  return (
    <Screen>
      <Title>{t("pro.earnings")}</Title>
      <Card>
        <Text muted size={14}>
          {t("pro.balance")}
        </Text>
        <Text weight="semibold" size={22}>
          {formatMoney(e.balance.ETB, "ETB")}
          {e.balance.USD > 0 ? ` · ${formatMoney(e.balance.USD, "USD")}` : ""}
        </Text>
      </Card>
      <Card>
        {e.ledger.slice(0, 30).map((l) => (
          <Row
            key={l.id}
            label={`${new Date(l.createdAt).toLocaleDateString()} · ${l.description}`}
            value={formatMoney(l.amount, l.currency)}
          />
        ))}
      </Card>
      <Title>{t("pro.payoutHistory")}</Title>
      <Card>
        {e.payouts.map((p) => (
          <Row
            key={p.id}
            label={`${new Date(p.createdAt).toLocaleDateString()} · ${p.status}`}
            value={formatMoney(p.amount, p.currency)}
          />
        ))}
      </Card>
    </Screen>
  );
}
