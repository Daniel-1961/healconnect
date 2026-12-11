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

/**
 * Files the API serves at its own paths (e.g. a professional's photo, "/photos/<id>") must be
 * fetched through the API address, not the web app's: "/photos/x" becomes "/api/photos/x".
 */
export function assetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return path.startsWith("/") && !path.startsWith("//") ? `${API_URL.replace(/\/$/, "")}${path}` : path;
}

// Called when the server refuses the refresh token (the session ended, or the password was changed)
const expiredListeners = new Set<() => void>();
export const onSessionExpired = (l: () => void) => {
  expiredListeners.add(l);
  return () => void expiredListeners.delete(l);
};

/** Where staff sign in. Set at build time; in development the console runs on port 5174. */
export const ADMIN_URL: string | undefined =
  import.meta.env.VITE_ADMIN_URL || (import.meta.env.DEV ? "http://localhost:5174" : undefined);

export const api = createApiClient({
  baseUrl: API_URL,
  getAccessToken: tokenStore.get,
  setAccessToken: tokenStore.set,
  getLanguage: () => i18n.language,
  onUnauthorized: () => expiredListeners.forEach((l) => l()),
});
