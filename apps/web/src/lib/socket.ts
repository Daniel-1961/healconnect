import * as React from "react";
import { io, type Socket } from "socket.io-client";
import { tokenStore } from "./api";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || undefined; // same origin (Vite proxy in dev)

/** One authenticated socket per mounted screen; reconnects with a fresh token. */
export function useSocket(enabled = true): Socket | null {
  const [socket, setSocket] = React.useState<Socket | null>(null);
  React.useEffect(() => {
    if (!enabled) return;
    const s = io(SOCKET_URL ?? "/", {
      path: "/socket.io",
      auth: (cb) => cb({ token: tokenStore.get() }),
      transports: ["websocket", "polling"],
      reconnectionDelayMax: 10_000,
    });
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [enabled]);
  return socket;
}
