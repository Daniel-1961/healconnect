import { type AuthResponse, type MeDto, type Role } from "@healconnect/shared";
import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import i18n from "../../i18n";
import { api, onSessionExpired, tokenStore } from "../../lib/api";

interface AuthState {
  user: MeDto | null;
  ready: boolean;
  /** The server could not be reached while restoring the session: offer Try again, not the login page. */
  unreachable: boolean;
  retry: () => void;
  setSession: (r: AuthResponse) => void;
  refreshMe: () => Promise<void>;
  logout: (all?: boolean) => Promise<void>;
}

const AuthContext = React.createContext<AuthState | null>(null);

/** Staff use the admin console; the website does not keep them signed in (WEB-17). */
export const isStaffRole = (r: Role) =>
  r === "ADMIN" || r === "SUPER_ADMIN" || r === "SUPPORT_AGENT" || r === "FACILITY_ADMIN" || r === "SPONSOR";

const ENDED_KEY = "hc-session-ended";
/** True once, after the server ended the session, so the login page can say "Please log in again". */
export function takeSessionEnded() {
  try {
    const v = sessionStorage.getItem(ENDED_KEY) === "1";
    sessionStorage.removeItem(ENDED_KEY);
    return v;
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<MeDto | null>(null);
  const [ready, setReady] = React.useState(false);
  const [unreachable, setUnreachable] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);
  const qc = useQueryClient();
  const userRef = React.useRef(user);
  userRef.current = user;

  const refreshMe = React.useCallback(async () => {
    const me = await api.get<MeDto>("/me");
    setUser(me);
  }, []);

  // On load, try to restore the session from the httpOnly refresh cookie. A network failure is not a
  // logout: the page shows Try again and keeps the visitor where they were (WEB-20).
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api.restore();
      let failed = r === "unreachable";
      if (r === "ok") {
        try {
          const me = await api.get<MeDto>("/me");
          if (!cancelled) setUser(me);
        } catch (e) {
          // 401 here means signed out; anything else (network, server) is "try again"
          failed = (e as { status?: number }).status !== 401;
        }
      }
      if (cancelled) return;
      setUnreachable(failed);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // The server refused the refresh token mid-visit: drop the stale user so the header updates, and let
  // the login page explain why (WEB-17)
  React.useEffect(
    () =>
      onSessionExpired(() => {
        if (!userRef.current) return;
        try {
          sessionStorage.setItem(ENDED_KEY, "1");
        } catch {
          /* storage unavailable */
        }
        setUser(null);
        qc.clear();
      }),
    [qc],
  );

  const setSession = React.useCallback((r: AuthResponse) => {
    tokenStore.set(r.accessToken);
    setUser(r.user);
    if (r.user.language && r.user.language !== i18n.language) void i18n.changeLanguage(r.user.language);
  }, []);

  const logout = React.useCallback(
    async (all = false) => {
      try {
        await api.post(all ? "/auth/logout-all" : "/auth/logout");
      } catch {
        /* ignore */
      }
      tokenStore.set(null);
      setUser(null);
      qc.clear();
    },
    [qc],
  );

  // Back to "loading" first, so guards wait instead of sending the visitor to the login page
  const retry = React.useCallback(() => {
    setReady(false);
    setUnreachable(false);
    setAttempt((n) => n + 1);
  }, []);

  const value = React.useMemo(
    () => ({ user, ready, unreachable, retry, setSession, refreshMe, logout }),
    [user, ready, unreachable, retry, setSession, refreshMe, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
