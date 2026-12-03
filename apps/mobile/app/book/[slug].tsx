// Booking (FR-13): session type, time (Addis time with Ethiopian date), review, pay in a secure in-app browser.
import {
  type BookingDto,
  formatEthiopian,
  formatMoney,
  formatTime,
  type ProfessionalProfileDto,
  type SlotDayDto,
} from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { CrisisButton } from "../../src/components/CrisisButton";
import { Button, Card, Chip, Loading, Row, Screen, Text, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";
import { payForBooking } from "../../src/lib/pay";

export default function BookScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t, i18n } = useTranslation();
  const lng = i18n.language as "en" | "am" | "om";
  const pro = useQuery({
    queryKey: ["pro", slug, lng],
    queryFn: () => api.get<ProfessionalProfileDto>(`/professionals/${slug}`),
  });
  const p = pro.data;
  const [feeKey, setFeeKey] = React.useState<string | null>(null);
  const fee = p?.fees.find((f) => `${f.sessionType}:${f.durationMinutes}` === feeKey) ?? p?.fees[0];
  const [date, setDate] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string>();
  const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const slots = useQuery({
    queryKey: ["slots", p?.id, fee?.durationMinutes],
    queryFn: () =>
      api.get<{ days: SlotDayDto[] }>(`/professionals/${p!.id}/slots`, {
        from: today,
        days: 14,
        durationMinutes: fee!.durationMinutes,
      }),
    enabled: !!p && !!fee,
  });
  const days = slots.data?.days ?? [];
  const day = days.find((d) => d.date === date) ?? days.find((d) => d.slots.length);

  const book = async () => {
    if (!p || !fee || !slot) return;
    setBusy(true);
    setMsg(undefined);
    try {
      const b = await api.post<BookingDto>("/bookings", {
        professionalId: p.id,
        sessionType: fee.sessionType,
        durationMinutes: fee.durationMinutes,
        startsAt: slot,
        currency: "ETB",
      });
      if (b.status === "HELD") {
        setMsg(t("mobile.checkingPayment"));
        const r = await payForBooking(b.id);
        setMsg(r === "SUCCESSFUL" ? t("mobile.paid") : t("mobile.notPaid"));
      }
      router.replace("/(client)/bookings");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t("common.errorTitle"));
    } finally {
      setBusy(false);
    }
  };

  if (!p || !fee) return <Loading label={t("common.loading")} />;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: t("booking.title") }} />
      <Screen>
        <Title>{[p.title, p.fullName].filter(Boolean).join(" ")}</Title>
        <Text weight="semibold">{t("booking.chooseType")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {p.fees.map((f) => {
            const k = `${f.sessionType}:${f.durationMinutes}`;
            return (
              <Chip
                key={k}
                label={`${t(`sessionTypes.${f.sessionType}`)} ${f.durationMinutes}′`}
                selected={k === `${fee.sessionType}:${fee.durationMinutes}`}
                onPress={() => (setFeeKey(k), setSlot(null))}
              />
            );
          })}
        </View>
        <Text weight="semibold">{t("booking.stepTime")}</Text>
        {slots.isLoading ? (
          <Loading label={t("common.loading")} />
        ) : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {days.map((d) => (
                <Chip
                  key={d.date}
                  label={`${new Date(`${d.date}T12:00:00+03:00`).toLocaleDateString(lng === "en" ? "en-US" : `${lng}-ET`, { weekday: "short", day: "numeric", timeZone: "Africa/Addis_Ababa" })}`}
                  selected={d.date === day?.date}
                  onPress={() => (setDate(d.date), setSlot(null))}
                />
              ))}
            </ScrollView>
            {day && (
              <Text muted size={14}>
                {day.ethiopianDate}
              </Text>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {day?.slots.length ? (
                day.slots.map((s) => (
                  <Chip
                    key={s.startsAt}
                    label={formatTime(s.startsAt)}
                    selected={slot === s.startsAt}
                    onPress={() => setSlot(s.startsAt)}
                  />
                ))
              ) : (
                <Text muted>{t("booking.noSlots", { defaultValue: "—" })}</Text>
              )}
            </View>
          </>
        )}
        {slot && (
          <Card>
            <Row
              label={t("booking.when", { defaultValue: "When" })}
              value={`${formatTime(slot)} · ${formatEthiopian(new Date(slot), lng)}`}
            />
            <Row label={t("booking.price")} value={formatMoney(fee.priceEtb, "ETB")} />
            <Text muted size={14}>
              {t("mobile.payInBrowser")}
            </Text>
            <Button
              title={t("booking.pay", { amount: formatMoney(fee.priceEtb, "ETB") })}
              loading={busy}
              onPress={() => void book()}
            />
          </Card>
        )}
        {msg ? <Text accessibilityLiveRegion="polite">{msg}</Text> : null}
      </Screen>
      <CrisisButton />
    </View>
  );
}
