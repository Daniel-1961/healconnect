import * as React from "react";
import { io, type Socket } from "socket.io-client";
import { api, tokenStore } from "./api";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || undefined; // same origin (Vite proxy in dev)

/** Seconds until the access token expires (0 if missing or unreadable). */
function secondsLeft(token: string | null): number {
  if (!token) return 0;
  try {
    const payload = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as {
      exp?: number;
    };
    return payload.exp ? payload.exp - Date.now() / 1000 : 0;
  } catch {
    return 0;
  }
}

/**
 * The access token lives 15 minutes. A socket that reconnects later (after a network drop in a long
 * session) must not send an expired one, or the server refuses it and socket.io stops retrying (SES-03).
 */
async function freshToken(): Promise<string | null> {
  if (secondsLeft(tokenStore.get()) < 60) await api.refresh().catch(() => false);
  return tokenStore.get();
}

/** One authenticated socket per mounted screen; every (re)connect uses a fresh token. */
export function useSocket(enabled = true): Socket | null {
  const [socket, setSocket] = React.useState<Socket | null>(null);
  React.useEffect(() => {
    if (!enabled) return;
    const s = io(SOCKET_URL ?? "/", {
      path: "/socket.io",
      auth: (cb) => void freshToken().then((token) => cb({ token })),
      transports: ["websocket", "polling"],
      reconnectionDelayMax: 10_000,
    });
    // Refused by the server (token expired between check and use, or clock skew): refresh and try again.
    // socket.io does not retry by itself after a refusal.
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    s.on("connect_error", (err) => {
      if (err.message !== "UNAUTHORIZED" || s.active) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        void api
          .refresh()
          .catch(() => false)
          .then((ok) => ok && s.connect());
      }, 2000);
    });
    setSocket(s);
    return () => {
      clearTimeout(retryTimer);
      s.disconnect();
    };
  }, [enabled]);
  return socket;
}
