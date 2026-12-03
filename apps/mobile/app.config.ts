// Expo config (Prompt 21). Android first. A discreet build uses a neutral name and icon label:
//   HC_DISCREET=1 npx expo prebuild   ->  app name "Calm Notes" (nothing on the home screen says "mental health")
import type { ConfigContext, ExpoConfig } from "expo/config";

const discreet = process.env.HC_DISCREET === "1";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: discreet ? "Calm Notes" : "HealConnect",
  slug: "healconnect",
  scheme: "healconnect",
  version: "0.1.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  backgroundColor: "#F7FAFA",
  ios: {
    bundleIdentifier: discreet ? "et.healconnect.calm" : "et.healconnect.app",
    supportsTablet: false,
    infoPlist: {
      NSCameraUsageDescription: "Used only during your video sessions.",
      NSMicrophoneUsageDescription: "Used only during your voice and video sessions.",
      NSFaceIDUsageDescription: "Unlock the app with Face ID.",
    },
  },
  android: {
    package: discreet ? "et.healconnect.calm" : "et.healconnect.app",
    adaptiveIcon: {
      backgroundColor: "#EAF4F3",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    permissions: ["CAMERA", "RECORD_AUDIO", "MODIFY_AUDIO_SETTINGS", "USE_BIOMETRIC", "POST_NOTIFICATIONS"],
    blockedPermissions: ["android.permission.READ_CONTACTS", "android.permission.ACCESS_FINE_LOCATION"],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-font",
    "expo-localization",
    ["expo-local-authentication", { faceIDPermission: "Unlock the app with Face ID." }],
    ["expo-notifications", { color: "#1B7F79" }],
    "@livekit/react-native-expo-plugin",
  ],
  experiments: { typedRoutes: false },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "http://10.0.2.2:4000",
    discreet,
  },
});
