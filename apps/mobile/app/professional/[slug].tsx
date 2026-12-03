// Professional profile (FR-05). Contact details are never shown here (FR-16 / section 5).
import { formatMoney, type ProfessionalProfileDto } from "@healconnect/shared";
import { useQuery } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { CrisisButton } from "../../src/components/CrisisButton";
import { Badge, Button, Card, Loading, Row, Screen, Text, Title } from "../../src/components/ui";
import { api } from "../../src/lib/api";

export default function ProfileScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { t, i18n } = useTranslation();
  const q = useQuery({
    queryKey: ["pro", slug, i18n.language],
    queryFn: () => api.get<ProfessionalProfileDto>(`/professionals/${slug}`),
  });
  const p = q.data;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: "" }} />
      <Screen>
        {!p ? (
          <Loading label={t("common.loading")} />
        ) : (
          <>
            <Title>{[p.title, p.fullName].filter(Boolean).join(" ")}</Title>
            <Text muted>
              {t(`types.${p.type}`)} · {p.city} · {t("profile.experience", { count: p.yearsExperience })}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {p.verified && <Badge tone="teal">✓ {t("common.verified")}</Badge>}
              {p.specializations.map((s) => (
                <Badge key={s.slug}>{s.name}</Badge>
              ))}
            </View>
            {p.bio ? (
              <Card>
                <Text>{p.bio}</Text>
              </Card>
            ) : null}
            <Card>
              {p.fees.map((f) => (
                <Row
                  key={`${f.sessionType}${f.durationMinutes}`}
                  label={`${t(`sessionTypes.${f.sessionType}`)} · ${t("common.minutes", { count: f.durationMinutes })}`}
                  value={formatMoney(f.priceEtb, "ETB")}
                />
              ))}
            </Card>
            <Button
              title={t("profile.book", { defaultValue: t("booking.title") })}
              onPress={() => router.push(`/book/${p.slug}`)}
            />
          </>
        )}
      </Screen>
      <CrisisButton />
    </View>
  );
}
