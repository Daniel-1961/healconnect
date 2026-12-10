import { createApiClient } from "@healconnect/shared";
import i18n from "../i18n";

export const SESSION_ENDED_KEY = "hc-admin-session-ended";

let accessToken: string | null = null;
export const tokenStore = { get: () => accessToken, set: (t: string | null) => void (accessToken = t) };
export const API_URL = import.meta.env.VITE_API_URL ?? "/api";

export const api = createApiClient({
  baseUrl: API_URL,
  getAccessToken: tokenStore.get,
  setAccessToken: tokenStore.set,
  getLanguage: () => i18n.language,
  // The sign-in ran out (not a sign-out): the login page says so (ADM-13)
  onUnauthorized: () => {
    sessionStorage.setItem(SESSION_ENDED_KEY, "1");
    window.location.assign("/login");
  },
});
