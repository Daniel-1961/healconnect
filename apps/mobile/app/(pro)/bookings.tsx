import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { ProBookingCard, type ProBooking } from "../../src/components/ProBookingCard";
import { Chip, Empty, Loading, Screen, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";

export default function ProBookings() {
  const { t } = useTranslation();
  const [scope, setScope] = React.useState<"pending" | "upcoming" | "past">("pending");
  const q = useQuery({
    queryKey: ["pro-bookings", scope],
    queryFn: () => api.get<(ProBooking & { client?: { name: string } })[]>("/pro/bookings", { scope }),
  });
  return (
    <Screen>
      <Title>{t("pro.bookings")}</Title>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {(["pending", "upcoming", "past"] as const).map((s) => (
          <Chip
            key={s}
            label={t(s === "pending" ? "bookings.status.PENDING_ACCEPT" : `bookings.${s}`)}
            selected={scope === s}
            onPress={() => setScope(s)}
          />
        ))}
      </View>
      {q.isLoading ? (
        <Loading label={t("common.loading")} />
      ) : !q.data?.length ? (
        <Empty title={t("bookings.emptyUpcoming")} />
      ) : (
        q.data.map((b) => (
          <ProBookingCard key={b.id} b={{ ...b, clientName: b.clientName ?? b.client?.name ?? "" }} />
        ))
      )}
    </Screen>
  );
}
