// API client for the app. The refresh token lives in the device keystore (expo-secure-store), never in plain storage.
import { createApiClient } from "@healconnect/shared";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import i18n from "./i18n";

const REFRESH_KEY = "hc.refresh";
let accessToken: string | null = null;
let onLogout: (() => void) | null = null;

export const API_URL = (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? "http://10.0.2.2:4000";

export const tokens = {
  access: () => accessToken,
  setAccess: (t: string | null) => void (accessToken = t),
  getRefresh: () => SecureStore.getItemAsync(REFRESH_KEY),
  setRefresh: async (t: string | null) => {
    if (t)
      await SecureStore.setItemAsync(REFRESH_KEY, t, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    else await SecureStore.deleteItemAsync(REFRESH_KEY);
  },
  onLogout: (fn: () => void) => void (onLogout = fn),
};

export const api = createApiClient({
  baseUrl: API_URL,
  client: "mobile",
  getAccessToken: tokens.access,
  setAccessToken: tokens.setAccess,
  getRefreshToken: tokens.getRefresh,
  setRefreshToken: tokens.setRefresh,
  getLanguage: () => i18n.language,
  onUnauthorized: () => onLogout?.(),
});
