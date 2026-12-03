// Session state for the app. Professionals and clients use the same app; the role decides the screens.
import type { AuthResponse, MeDto } from "@healconnect/shared";
import * as React from "react";
import { api, tokens } from "./api";
import { registerPush } from "./push";

interface AuthState {
  user: MeDto | null;
  ready: boolean;
  setSession: (r: AuthResponse & { refreshToken?: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = React.createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<MeDto | null>(null);
  const [ready, setReady] = React.useState(false);

  const logout = React.useCallback(async () => {
    const refreshToken = await tokens.getRefresh();
    await api.post("/auth/logout", { refreshToken }).catch(() => undefined);
    tokens.setAccess(null);
    await tokens.setRefresh(null);
    setUser(null);
  }, []);

  React.useEffect(() => {
    tokens.onLogout(() => void logout());
    void (async () => {
      if ((await tokens.getRefresh()) && (await api.refresh())) {
        const me = await api.get<MeDto>("/me").catch(() => null);
        // Staff use the admin website, not the app
        if (me && (me.role === "CLIENT" || me.role === "PROFESSIONAL")) setUser(me);
      }
      setReady(true);
    })();
  }, [logout]);

  const setSession = React.useCallback(async (r: AuthResponse & { refreshToken?: string }) => {
    tokens.setAccess(r.accessToken);
    if (r.refreshToken) await tokens.setRefresh(r.refreshToken);
    setUser(r.user);
    void registerPush();
  }, []);

  const value = React.useMemo(() => ({ user, ready, setSession, logout }), [user, ready, setSession, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => React.useContext(Ctx)!;
