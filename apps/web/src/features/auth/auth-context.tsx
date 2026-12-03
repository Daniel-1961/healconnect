import type { AuthResponse, MeDto } from "@healconnect/shared";
import { useQueryClient } from "@tanstack/react-query";
import * as React from "react";
import i18n from "../../i18n";
import { api, tokenStore } from "../../lib/api";

interface AuthState {
  user: MeDto | null;
  ready: boolean;
  setSession: (r: AuthResponse) => void;
  refreshMe: () => Promise<void>;
  logout: (all?: boolean) => Promise<void>;
}

const AuthContext = React.createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<MeDto | null>(null);
  const [ready, setReady] = React.useState(false);
  const qc = useQueryClient();

  const refreshMe = React.useCallback(async () => {
    const me = await api.get<MeDto>("/me");
    setUser(me);
  }, []);

  // On load, try to restore the session from the httpOnly refresh cookie.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      if (await api.refresh()) {
        try {
          const me = await api.get<MeDto>("/me");
          if (!cancelled) setUser(me);
        } catch {
          /* not logged in */
        }
      }
      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  const value = React.useMemo(() => ({ user, ready, setSession, refreshMe, logout }), [user, ready, setSession, refreshMe, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
