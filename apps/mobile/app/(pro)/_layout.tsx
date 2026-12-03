// Professional mode in the same app (Prompt 21): today, bookings, earnings, account.
import { Redirect, Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../src/lib/auth";
import { colors, fontFor } from "../../src/theme";

export default function ProTabs() {
  const { t } = useTranslation();
  const { user, ready } = useAuth();
  if (ready && user?.role !== "PROFESSIONAL") return <Redirect href="/" />;
  const label = (s: string) => ({ title: s, tabBarLabelStyle: { fontFamily: fontFor(s), fontSize: 12 } });
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.teal,
        tabBarInactiveTintColor: colors.inkMuted,
        tabBarStyle: { minHeight: 56 },
      }}
    >
      <Tabs.Screen name="index" options={label(t("mobile.today"))} />
      <Tabs.Screen name="bookings" options={label(t("pro.bookings"))} />
      <Tabs.Screen name="earnings" options={label(t("pro.earnings"))} />
      <Tabs.Screen name="account" options={label(t("nav.account"))} />
    </Tabs>
  );
}
