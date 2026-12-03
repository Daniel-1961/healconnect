import type { AuthResponse, MeDto } from "@healconnect/shared";
import * as React from "react";
import { api, tokenStore } from "./api";

interface State {
  user: MeDto | null;
  ready: boolean;
  setSession: (r: AuthResponse) => void;
  logout: () => Promise<void>;
}
const Ctx = React.createContext<State | null>(null);
const STAFF = ["ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT", "FACILITY_ADMIN", "SPONSOR"];

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<MeDto | null>(null);
  const [ready, setReady] = React.useState(false);
  React.useEffect(() => {
    (async () => {
      if (await api.refresh()) {
        const me = await api.get<MeDto>("/me").catch(() => null);
        if (me && STAFF.includes(me.role)) setUser(me);
      }
      setReady(true);
    })();
  }, []);
  const value = React.useMemo<State>(
    () => ({
      user,
      ready,
      setSession: (r) => {
        tokenStore.set(r.accessToken);
        setUser(r.user);
      },
      logout: async () => {
        await api.post("/auth/logout").catch(() => undefined);
        tokenStore.set(null);
        setUser(null);
      },
    }),
    [user, ready],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useAuth = () => React.useContext(Ctx)!;
export const isAdmin = (u: MeDto | null) => !!u && (u.role === "ADMIN" || u.role === "SUPER_ADMIN");
export const isFacilityAdmin = (u: MeDto | null) => u?.role === "FACILITY_ADMIN";
export const isSponsor = (u: MeDto | null) => u?.role === "SPONSOR";
