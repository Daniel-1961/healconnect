import { formatTime } from "@healconnect/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { api } from "../lib/api";
import { Badge, Button, Card, Text } from "./ui";

export interface ProBooking {
  id: string;
  startsAt: string;
  endsAt: string;
  sessionType: string;
  status: string;
  durationMinutes: number;
  clientName: string;
}

export function ProBookingCard({ b }: { b: ProBooking }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const act = useMutation({
    mutationFn: (action: "accept" | "decline") => api.post(`/pro/bookings/${b.id}/${action}`, {}),
    onSuccess: () => void qc.invalidateQueries(),
  });
  const online = ["VIDEO", "VOICE", "CHAT"].includes(b.sessionType);
  const canStart =
    b.status === "CONFIRMED" &&
    online &&
    new Date(b.startsAt).getTime() - Date.now() <= 10 * 60_000 &&
    new Date(b.endsAt).getTime() > Date.now();
  return (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
        <Text weight="semibold" style={{ flex: 1 }}>
          {formatTime(b.startsAt)} · {b.clientName}
        </Text>
        <Badge
          tone={b.status === "CONFIRMED" ? "success" : b.status === "PENDING_ACCEPT" ? "warning" : "neutral"}
        >
          {t(`bookings.status.${b.status}`)}
        </Badge>
      </View>
      <Text muted size={14}>
        {new Date(b.startsAt).toLocaleDateString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
          timeZone: "Africa/Addis_Ababa",
        })}{" "}
        · {t(`sessionTypes.${b.sessionType}`)} · {t("common.minutes", { count: b.durationMinutes })}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {b.status === "PENDING_ACCEPT" && (
          <>
            <Button title={t("pro.accept")} loading={act.isPending} onPress={() => act.mutate("accept")} />
            <Button title={t("pro.decline")} variant="secondary" onPress={() => act.mutate("decline")} />
          </>
        )}
        {canStart && (
          <Button title={t("session.startSession")} onPress={() => router.push(`/session/${b.id}`)} />
        )}
      </View>
    </Card>
  );
}
