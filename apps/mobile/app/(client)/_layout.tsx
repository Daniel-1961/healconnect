import { Redirect, Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { CrisisButton } from "../../src/components/CrisisButton";
import { useAuth } from "../../src/lib/auth";
import { colors, fontFor } from "../../src/theme";

export default function ClientTabs() {
  const { t } = useTranslation();
  const { user, ready } = useAuth();
  if (ready && !user) return <Redirect href="/login" />;
  const label = (s: string) => ({ title: s, tabBarLabelStyle: { fontFamily: fontFor(s), fontSize: 12 } });
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.teal,
          tabBarInactiveTintColor: colors.inkMuted,
          tabBarStyle: { minHeight: 56 },
        }}
      >
        <Tabs.Screen name="index" options={label(t("nav.find"))} />
        <Tabs.Screen name="bookings" options={label(t("nav.myBookings"))} />
        <Tabs.Screen name="documents" options={label(t("nav.documents"))} />
        <Tabs.Screen name="account" options={label(t("nav.account"))} />
      </Tabs>
      {/* Crisis button on every client screen (FR-25) */}
      <CrisisButton />
    </View>
  );
}
