// Root of the app: fonts, data cache, language, session, app lock (Prompt 21).
// Import single weights only: the package index would bundle every weight (several MB) on cheap phones
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { NotoSansEthiopic_400Regular } from "@expo-google-fonts/noto-sans-ethiopic/400Regular";
import { NotoSansEthiopic_600SemiBold } from "@expo-google-fonts/noto-sans-ethiopic/600SemiBold";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { LockScreen } from "../src/components/LockScreen";
import { Loading } from "../src/components/ui";
import { AuthProvider } from "../src/lib/auth";
import "../src/lib/i18n";
import { LockProvider, useLock } from "../src/lib/lock";
import { colors } from "../src/theme";

// Slow networks: retry a little, keep data fresh for a minute, do not refetch on every focus
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 2, staleTime: 60_000, refetchOnWindowFocus: false } },
});

function Gate({ children }: { children: React.ReactNode }) {
  const { locked } = useLock();
  return (
    <>
      {children}
      {locked && <LockScreen />}
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_600SemiBold,
    NotoSansEthiopic_400Regular,
    NotoSansEthiopic_600SemiBold,
  });
  if (!fontsLoaded) return <Loading label="Loading" />;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <LockProvider>
            <Gate>
              <StatusBar style="dark" />
              <Stack
                screenOptions={{
                  headerShadowVisible: false,
                  headerStyle: { backgroundColor: colors.page },
                  headerTintColor: colors.navy,
                  contentStyle: { backgroundColor: colors.page },
                }}
              >
                <Stack.Screen name="index" options={{ headerShown: false }} />
                <Stack.Screen name="language" options={{ headerShown: false }} />
                <Stack.Screen name="login" options={{ headerShown: false }} />
                <Stack.Screen name="(client)" options={{ headerShown: false }} />
                <Stack.Screen name="(pro)" options={{ headerShown: false }} />
                <Stack.Screen name="session/[bookingId]" options={{ headerShown: false }} />
              </Stack>
            </Gate>
          </LockProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
