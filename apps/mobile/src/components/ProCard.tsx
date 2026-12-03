import { formatMoney, type ProfessionalCardDto } from "@healconnect/shared";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";
import { colors } from "../theme";
import { Badge, Card, Text } from "./ui";

export function ProCard({ p }: { p: ProfessionalCardDto }) {
  const { t } = useTranslation();
  return (
    <Pressable accessibilityRole="link" onPress={() => router.push(`/professional/${p.slug}`)}>
      <Card>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text weight="semibold" size={17}>
              {[p.title, p.fullName].filter(Boolean).join(" ")}
            </Text>
            <Text muted size={14}>
              {t(`types.${p.type}`)} · {p.city}
            </Text>
          </View>
          {p.verified && <Badge tone="teal">✓</Badge>}
        </View>
        <Text size={14} muted numberOfLines={1}>
          {p.specializations.map((s) => s.name).join(" · ")}
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text weight="semibold">
            {p.fromPriceEtb != null ? `${t("common.from")} ${formatMoney(p.fromPriceEtb, "ETB")}` : ""}
          </Text>
          <Text size={14} style={{ color: colors.success }}>
            ★ {p.rating.toFixed(1)}
          </Text>
        </View>
      </Card>
    </Pressable>
  );
}
