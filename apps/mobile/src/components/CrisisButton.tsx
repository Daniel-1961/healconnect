// Crisis button on every client screen (FR-25). Red only here. Calls work without being logged in.
import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { Linking, Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../lib/api";
import { colors, radius, spacing } from "../theme";
import { Button, Card, Text } from "./ui";

interface Line {
  id: string;
  name: string;
  phone: string;
  description: string | null;
}

export function CrisisSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["crisis-lines"],
    queryFn: () => api.get<{ lines: Line[]; callCenter: string | null }>("/crisis-lines"),
    staleTime: 3_600_000,
  });
  // Offline fallback: police and ambulance are always shown
  const lines = q.data?.lines ?? [
    { id: "p", name: "Police", phone: "991", description: null },
    { id: "a", name: "Ambulance", phone: "907", description: null },
  ];
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "rgba(15,42,68,0.4)", justifyContent: "flex-end" }}>
        <View
          style={{
            backgroundColor: colors.tealSoft,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            maxHeight: "90%",
          }}
        >
          <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}>
            <Text weight="semibold" size={22} style={{ color: colors.navy }} accessibilityRole="header">
              {t("crisis.title")}
            </Text>
            <Text muted>{t("crisis.body")}</Text>
            {lines.map((l) => (
              <Card
                key={l.id}
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
              >
                <View style={{ flex: 1 }}>
                  <Text weight="semibold">{l.name}</Text>
                  {l.description ? (
                    <Text muted size={14}>
                      {l.description}
                    </Text>
                  ) : null}
                </View>
                <Button
                  title={l.phone}
                  variant="danger"
                  onPress={() => void Linking.openURL(`tel:${l.phone.replace(/\s/g, "")}`)}
                  accessibilityLabel={`${l.name}: ${t("crisis.call", { phone: l.phone })}`}
                />
              </Card>
            ))}
            <Text muted size={14}>
              {t("crisis.notEmergency")}
            </Text>
            <Button title={t("common.close")} variant="secondary" onPress={onClose} />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function CrisisButton() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("crisis.button")}
        onPress={() => setOpen(true)}
        style={{
          position: "absolute",
          right: spacing.md,
          bottom: insets.bottom + 72,
          backgroundColor: colors.danger,
          borderRadius: radius.pill,
          paddingHorizontal: 16,
          minHeight: 48,
          justifyContent: "center",
          elevation: 4,
        }}
      >
        <Text weight="semibold" style={{ color: "#fff" }}>
          {t("crisis.button")}
        </Text>
      </Pressable>
      <CrisisSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}
