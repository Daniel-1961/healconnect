import { createApiClient } from "@healconnect/shared";
import i18n from "../i18n";

// Access token is kept in memory only (not localStorage) to limit XSS exposure.
let accessToken: string | null = null;
const listeners = new Set<(t: string | null) => void>();

export const tokenStore = {
  get: () => accessToken,
  set: (t: string | null) => {
    accessToken = t;
    listeners.forEach((l) => l(t));
  },
  subscribe: (l: (t: string | null) => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export const API_URL = import.meta.env.VITE_API_URL ?? "/api";

export const api = createApiClient({
  baseUrl: API_URL,
  getAccessToken: tokenStore.get,
  setAccessToken: tokenStore.set,
  getLanguage: () => i18n.language,
});
