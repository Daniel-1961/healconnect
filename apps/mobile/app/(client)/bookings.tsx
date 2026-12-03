// My bookings (FR-13): join online sessions, pay a held booking, cancel.
import { type BookingDto, formatEthiopian, formatMoney, formatTime } from "@healconnect/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Alert, View } from "react-native";
import { Badge, Button, Card, Chip, Empty, Loading, Screen, Text, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";
import { payForBooking } from "../../src/lib/pay";

const ONLINE = ["VIDEO", "VOICE", "CHAT"];

export default function BookingsScreen() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [tab, setTab] = React.useState<"upcoming" | "past">("upcoming");
  const q = useQuery({
    queryKey: ["bookings", tab],
    queryFn: () => api.get<BookingDto[]>("/bookings", { scope: tab }),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.post(`/bookings/${id}/cancel`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["bookings"] }),
  });
  const lng = i18n.language as "en" | "am" | "om";
  return (
    <Screen>
      <Title>{t("bookings.title")}</Title>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Chip
          label={t("bookings.upcoming")}
          selected={tab === "upcoming"}
          onPress={() => setTab("upcoming")}
        />
        <Chip label={t("bookings.past")} selected={tab === "past"} onPress={() => setTab("past")} />
      </View>
      {q.isLoading ? (
        <Loading label={t("common.loading")} />
      ) : !q.data?.length ? (
        <Empty title={tab === "upcoming" ? t("bookings.emptyUpcoming") : t("bookings.emptyPast")} />
      ) : (
        q.data.map((b) => {
          const minutes = (new Date(b.startsAt).getTime() - Date.now()) / 60_000;
          const canJoin =
            b.status === "CONFIRMED" &&
            ONLINE.includes(b.sessionType) &&
            minutes <= 10 &&
            new Date(b.endsAt).getTime() > Date.now();
          return (
            <Card key={b.id}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text weight="semibold" style={{ flex: 1 }}>
                  {[b.professional.title, b.professional.fullName].filter(Boolean).join(" ")}
                </Text>
                <Badge
                  tone={
                    b.status === "CONFIRMED"
                      ? "success"
                      : b.status === "HELD" || b.status === "PENDING_ACCEPT"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {t(`bookings.status.${b.status}`)}
                </Badge>
              </View>
              <Text>
                {new Date(b.startsAt).toLocaleDateString(lng === "en" ? "en-US" : `${lng}-ET`, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  timeZone: "Africa/Addis_Ababa",
                })}{" "}
                · {formatTime(b.startsAt)}
              </Text>
              <Text muted size={14}>
                {formatEthiopian(new Date(b.startsAt), lng)} · {t(`sessionTypes.${b.sessionType}`)} ·{" "}
                {b.price === 0 ? t("common.free") : formatMoney(b.price, b.currency)}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {canJoin && (
                  <Button title={t("bookings.join")} onPress={() => router.push(`/session/${b.id}`)} />
                )}
                {b.status === "HELD" && (
                  <Button
                    title={t("bookings.payNow")}
                    onPress={() =>
                      void payForBooking(b.id).then(() => qc.invalidateQueries({ queryKey: ["bookings"] }))
                    }
                  />
                )}
                {tab === "upcoming" &&
                  ["HELD", "PENDING_ACCEPT", "CONFIRMED"].includes(b.status) &&
                  minutes > 0 && (
                    <Button
                      title={t("bookings.cancel")}
                      variant="ghost"
                      onPress={() =>
                        Alert.alert(t("bookings.cancelTitle"), "", [
                          { text: t("common.close"), style: "cancel" },
                          {
                            text: t("bookings.cancelConfirm"),
                            style: "destructive",
                            onPress: () => cancel.mutate(b.id),
                          },
                        ])
                      }
                    />
                  )}
              </View>
            </Card>
          );
        })
      )}
    </Screen>
  );
}
