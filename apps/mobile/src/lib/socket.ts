import { io, type Socket } from "socket.io-client";
import { API_URL, tokens } from "./api";

export function connectSocket(): Socket {
  return io(API_URL, { transports: ["websocket"], auth: (cb) => cb({ token: tokens.access() }) });
}
