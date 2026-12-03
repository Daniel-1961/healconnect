// Socket.IO: session chat (typing, read status, presence) and support chat (FR-14, FR-25).
import type http from "node:http";
import { Server, type Socket } from "socket.io";
import { chatMessageSchema } from "@healconnect/shared";
import { config } from "./config";
import { verifyAccessToken } from "./lib/jwt";
import { logger } from "./lib/logger";
import { type AuthUser, claimsToUser } from "./middleware/auth";
import { addMessage, markRead, sessionContextForUser, toMessageDto } from "./features/sessions/session.service";

let io: Server | null = null;
export const getIo = () => io;

type AuthedSocket = Socket & { data: { user: AuthUser } };

const room = (sessionId: string) => `session:${sessionId}`;

/** Emit a message to everyone in a session room, with "mine" computed per receiver. */
export async function emitSessionMessage(sessionId: string, message: Parameters<typeof toMessageDto>[0]) {
  if (!io) return;
  const sockets = await io.in(room(sessionId)).fetchSockets();
  for (const s of sockets) s.emit("session:message", toMessageDto(message, (s.data as { user: AuthUser }).user.id));
}

export function emitSessionStatus(sessionId: string, status: string) {
  io?.to(room(sessionId)).emit("session:status", { status });
}

async function presence(sessionId: string) {
  if (!io) return;
  const sockets = await io.in(room(sessionId)).fetchSockets();
  const roles = new Set(sockets.map((s) => (s.data as { role?: Record<string, string> }).role?.[sessionId]).filter(Boolean));
  io.to(room(sessionId)).emit("session:presence", { client: roles.has("client"), professional: roles.has("professional") });
}

export function attachRealtime(server: http.Server) {
  io = new Server(server, {
    cors: { origin: config.CORS_ORIGINS.split(",").map((o) => o.trim()), credentials: true },
    maxHttpBufferSize: 64 * 1024, // text only; voice notes go through REST upload
  });

  io.use((socket, next) => {
    const token = (socket.handshake.auth as { token?: string } | undefined)?.token;
    if (!token) return next(new Error("UNAUTHORIZED"));
    try {
      socket.data.user = claimsToUser(verifyAccessToken(token));
      next();
    } catch {
      next(new Error("UNAUTHORIZED"));
    }
  });

  io.on("connection", (raw) => {
    const socket = raw as AuthedSocket;
    const user = socket.data.user;
    (socket.data as { role?: Record<string, string> }).role = {};

    socket.on("session:join", async ({ sessionId }: { sessionId: string }, ack?: (r: unknown) => void) => {
      try {
        const ctx = await sessionContextForUser(user, { sessionId });
        await socket.join(room(sessionId));
        (socket.data as { role: Record<string, string> }).role[sessionId] = ctx.role;
        await presence(sessionId);
        ack?.({ ok: true, role: ctx.role });
      } catch {
        ack?.({ ok: false });
      }
    });

    socket.on("session:message", async ({ sessionId, body }: { sessionId: string; body: string }, ack?: (r: unknown) => void) => {
      try {
        if (!socket.rooms.has(room(sessionId))) throw new Error("not joined");
        const parsed = chatMessageSchema.parse({ body });
        const ctx = await sessionContextForUser(user, { sessionId });
        const m = await addMessage(ctx, user.id, { body: parsed.body });
        await emitSessionMessage(sessionId, m);
        ack?.({ ok: true, id: m.id });
      } catch (err) {
        logger.debug({ err: (err as Error).message }, "chat message rejected");
        ack?.({ ok: false });
      }
    });

    socket.on("session:typing", ({ sessionId, typing }: { sessionId: string; typing: boolean }) => {
      if (socket.rooms.has(room(sessionId))) socket.to(room(sessionId)).emit("session:typing", { typing: !!typing });
    });

    socket.on("session:read", async ({ sessionId }: { sessionId: string }) => {
      if (!socket.rooms.has(room(sessionId))) return;
      const ctx = await sessionContextForUser(user, { sessionId }).catch(() => null);
      if (!ctx) return;
      const ids = await markRead(ctx, user.id);
      if (ids.length) socket.to(room(sessionId)).emit("session:read", { ids });
    });

    socket.on("disconnecting", () => {
      for (const r of socket.rooms) if (r.startsWith("session:")) setTimeout(() => void presence(r.slice(8)), 50);
    });

    registerSupportHandlers(socket);
  });
  return io;
}

// Support chat handlers are registered by the support feature (Prompt 12).
type SupportRegistrar = (socket: AuthedSocket) => void;
const supportRegistrars: SupportRegistrar[] = [];
export const onSupportSocket = (fn: SupportRegistrar) => supportRegistrars.push(fn);
function registerSupportHandlers(socket: AuthedSocket) {
  for (const fn of supportRegistrars) fn(socket);
}
export type { AuthedSocket };
