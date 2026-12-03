import { createApiClient } from "@healconnect/shared";
import i18n from "../i18n";

let accessToken: string | null = null;
export const tokenStore = { get: () => accessToken, set: (t: string | null) => void (accessToken = t) };
export const API_URL = import.meta.env.VITE_API_URL ?? "/api";

export const api = createApiClient({
  baseUrl: API_URL,
  getAccessToken: tokenStore.get,
  setAccessToken: tokenStore.set,
  getLanguage: () => i18n.language,
  onUnauthorized: () => window.location.assign("/login"),
});
