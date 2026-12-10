// 24/7 support (FR-25) and call center tools (FR-18, Prompt 14).
// Clients open a chat ticket; agents answer in the admin app. Crisis tickets are flagged and listed first.
import { phoneSchema, supportTicketSchema } from "@healconnect/shared";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { callLogs, clients, supportAgents, supportMessages, supportTickets } from "../../db/schema";
import { audit } from "../../lib/audit";
import { decryptText, encryptText } from "../../lib/crypto";
import { forbidden, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { type AuthUser, requireAuth, requireStaff } from "../../middleware/auth";
import { getIo, onSupportSocket } from "../../realtime";
import { notify } from "../notifications/notify";

export const supportRouter = Router();

const ticketRoom = (id: string) => `ticket:${id}`;
const STAFF = ["ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT"];

// Words that suggest someone may be in danger. Used only to flag a ticket for priority, never to block help.
const CRISIS_WORDS =
  /\b(suicide|kill myself|end my life|hurt myself|self[- ]harm|ራሴን|ራስን ማጥፋት|of ajjeesuu|of miidhuu)\b/i;

async function ticketForUser(user: AuthUser, id: string) {
  const [t] = await db.select().from(supportTickets).where(eq(supportTickets.id, id));
  if (!t) throw notFound();
  if (STAFF.includes(user.role)) return t;
  if (user.clientId && t.clientId === user.clientId) return t;
  if (t.createdByUserId === user.id) return t;
  throw notFound();
}

function messageDto(m: typeof supportMessages.$inferSelect, viewerId: string, staffView: boolean) {
  return {
    id: m.id,
    body: decryptText(m.body) ?? "",
    mine: m.authorUserId === viewerId,
    ...(staffView ? { isInternal: m.isInternal } : {}),
    createdAt: m.createdAt.toISOString(),
  };
}

async function broadcast(ticketId: string, m: typeof supportMessages.$inferSelect, isCrisis?: boolean) {
  const io = getIo();
  if (!io) return;
  const sockets = await io.in(ticketRoom(ticketId)).fetchSockets();
  for (const s of sockets) {
    const u = (s.data as { user: AuthUser }).user;
    const staff = STAFF.includes(u.role);
    if (m.isInternal && !staff) continue; // internal agent notes never reach clients
    s.emit("support:message", { ticketId, ...messageDto(m, u.id, staff) });
  }
  // isCrisis is sent when a message has just made this a crisis ticket (SAF-10)
  io.to("support:agents").emit("support:ticket-updated", isCrisis ? { ticketId, isCrisis } : { ticketId });
}

// ---------- Client side ----------
supportRouter.post(
  "/support/tickets",
  requireAuth,
  ah(async (req, res) => {
    const input = parse(supportTicketSchema, req.body);
    const isCrisis = input.isCrisis || CRISIS_WORDS.test(`${input.subject} ${input.body}`);
    const [t] = await db
      .insert(supportTickets)
      .values({
        clientId: req.user!.clientId ?? null,
        subject: input.subject,
        isCrisis,
        priority: isCrisis ? "CRISIS" : "NORMAL",
        channel: "CHAT",
        createdByUserId: req.user!.id,
      })
      .returning();
    const [m] = await db
      .insert(supportMessages)
      .values({ ticketId: t!.id, authorUserId: req.user!.id, body: encryptText(input.body)! })
      .returning();
    getIo()?.to("support:agents").emit("support:ticket-updated", { ticketId: t!.id, isCrisis });
    res
      .status(201)
      .json({ id: t!.id, number: t!.number, isCrisis, firstMessage: messageDto(m!, req.user!.id, false) });
  }),
);

supportRouter.get(
  "/support/tickets",
  requireAuth,
  ah(async (req, res) => {
    // Clients see tickets about them; anyone (professionals too, SES-12) sees the tickets they opened
    const mine = eq(supportTickets.createdByUserId, req.user!.id);
    res.json(
      await db
        .select()
        .from(supportTickets)
        .where(req.user!.clientId ? or(eq(supportTickets.clientId, req.user!.clientId), mine) : mine)
        .orderBy(desc(supportTickets.updatedAt))
        .limit(50),
    );
  }),
);

supportRouter.get(
  "/support/tickets/:id/messages",
  requireAuth,
  ah(async (req, res) => {
    const t = await ticketForUser(req.user!, req.params.id!);
    const staff = STAFF.includes(req.user!.role);
    const rows = await db
      .select()
      .from(supportMessages)
      .where(eq(supportMessages.ticketId, t.id))
      .orderBy(asc(supportMessages.createdAt));
    res.json({
      ticket: t,
      messages: rows.filter((m) => staff || !m.isInternal).map((m) => messageDto(m, req.user!.id, staff)),
    });
  }),
);

supportRouter.post(
  "/support/tickets/:id/messages",
  requireAuth,
  ah(async (req, res) => {
    const { body, isInternal } = parse(
      z.object({ body: z.string().trim().min(1).max(4000), isInternal: z.boolean().default(false) }),
      req.body,
    );
    const t = await ticketForUser(req.user!, req.params.id!);
    const staff = STAFF.includes(req.user!.role);
    const [m] = await db
      .insert(supportMessages)
      .values({
        ticketId: t.id,
        authorUserId: req.user!.id,
        body: encryptText(body)!,
        isInternal: staff && isInternal,
      })
      .returning();
    const patch: Partial<typeof supportTickets.$inferInsert> = {};
    if (staff && !isInternal) {
      patch.status = t.status === "OPEN" ? "IN_PROGRESS" : t.status;
      if (!t.assignedAgentId && req.user!.agentId) patch.assignedAgentId = req.user!.agentId;
      if (t.createdByUserId && t.createdByUserId !== req.user!.id)
        // The notification opens this conversation, not just the support page (SES-12)
        await notify(t.createdByUserId, "support_reply", {}, `/support?ticket=${t.id}`);
    } else if (!staff && t.status === "WAITING_CLIENT") patch.status = "IN_PROGRESS";
    // SES-12: a new message on a finished ticket re-opens it, so it is back in the agents' queue
    else if (!staff && (t.status === "RESOLVED" || t.status === "CLOSED")) patch.status = "OPEN";
    const becameCrisis = !staff && CRISIS_WORDS.test(body) && !t.isCrisis;
    if (becameCrisis) Object.assign(patch, { isCrisis: true, priority: "CRISIS" });
    await db
      .update(supportTickets)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(supportTickets.id, t.id));
    await broadcast(t.id, m!, becameCrisis || undefined);
    res.status(201).json(messageDto(m!, req.user!.id, staff));
  }),
);

// ---------- Agent / admin side (Prompt 14) ----------
/** Live counts for the console header on every tab (SAF-10). */
const OPEN_STATUSES = ["OPEN", "IN_PROGRESS", "WAITING_CLIENT", "ESCALATED"] as const;
supportRouter.get(
  "/agent/tickets/counts",
  requireStaff,
  ah(async (_req, res) => {
    const [c] = await db
      .select({
        open: sql<number>`count(*)::int`,
        crisis: sql<number>`count(*) filter (where ${supportTickets.isCrisis})::int`,
        crisisUnassigned: sql<number>`count(*) filter (where ${supportTickets.isCrisis} and ${supportTickets.assignedAgentId} is null)::int`,
      })
      .from(supportTickets)
      .where(inArray(supportTickets.status, [...OPEN_STATUSES]));
    res.json(c ?? { open: 0, crisis: 0, crisisUnassigned: 0 });
  }),
);

supportRouter.get(
  "/agent/tickets",
  requireStaff,
  ah(async (req, res) => {
    const { status, q } = parse(
      z.object({ status: z.string().optional(), q: z.string().max(60).optional() }),
      req.query,
    );
    const statuses = (status ?? "OPEN,IN_PROGRESS,WAITING_CLIENT,ESCALATED").split(
      ",",
    ) as (typeof supportTickets.status.enumValues)[number][];
    const rows = await db
      .select({
        id: supportTickets.id,
        number: supportTickets.number,
        subject: supportTickets.subject,
        status: supportTickets.status,
        priority: supportTickets.priority,
        isCrisis: supportTickets.isCrisis,
        channel: supportTickets.channel,
        callerPhone: supportTickets.callerPhone,
        updatedAt: supportTickets.updatedAt,
        clientNickname: clients.nickname,
        agent: supportAgents.displayName,
      })
      .from(supportTickets)
      .leftJoin(clients, eq(clients.id, supportTickets.clientId))
      .leftJoin(supportAgents, eq(supportAgents.id, supportTickets.assignedAgentId))
      .where(
        and(
          inArray(supportTickets.status, statuses),
          q
            ? or(
                ilike(supportTickets.subject, `%${q}%`),
                ilike(clients.nickname, `%${q}%`),
                ilike(supportTickets.callerPhone, `%${q}%`),
              )
            : undefined,
        ),
      )
      // Crisis tickets always at the top
      .orderBy(
        desc(supportTickets.isCrisis),
        desc(sql`${supportTickets.priority} = 'HIGH'`),
        asc(supportTickets.createdAt),
      )
      .limit(200);
    res.json(rows);
  }),
);

supportRouter.patch(
  "/agent/tickets/:id",
  requireStaff,
  ah(async (req, res) => {
    const input = parse(
      z.object({
        status: z
          .enum(["OPEN", "IN_PROGRESS", "WAITING_CLIENT", "ESCALATED", "RESOLVED", "CLOSED"])
          .optional(),
        assignToMe: z.boolean().optional(),
        assignTo: z.string().uuid().nullable().optional(),
        priority: z.enum(["LOW", "NORMAL", "HIGH"]).optional(),
        isCrisis: z.boolean().optional(),
      }),
      req.body,
    );
    const [t] = await db.select().from(supportTickets).where(eq(supportTickets.id, req.params.id!));
    if (!t) throw notFound();
    await db
      .update(supportTickets)
      .set({
        ...(input.status ? { status: input.status } : {}),
        ...(input.assignToMe && req.user!.agentId ? { assignedAgentId: req.user!.agentId } : {}),
        ...(input.assignTo !== undefined ? { assignedAgentId: input.assignTo } : {}),
        ...(input.priority && !t.isCrisis ? { priority: input.priority } : {}),
        ...(input.isCrisis !== undefined
          ? { isCrisis: input.isCrisis, priority: input.isCrisis ? "CRISIS" : "NORMAL" }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, t.id));
    await audit(
      req,
      input.status === "ESCALATED" ? "ticket.escalate" : "ticket.update",
      "support_ticket",
      t.id,
      input,
    );
    getIo()?.to("support:agents").emit("support:ticket-updated", { ticketId: t.id });
    res.json({ ok: true });
  }),
);

/** Phone call tickets created by agents (FR-18). Caller phone stays inside the support tools. */
supportRouter.post(
  "/agent/tickets",
  requireStaff,
  ah(async (req, res) => {
    const input = parse(
      z.object({
        subject: z.string().min(3).max(120),
        note: z.string().max(4000).optional(),
        isCrisis: z.boolean().default(false),
        callerPhone: phoneSchema.optional(),
        clientId: z.string().uuid().optional(),
      }),
      req.body,
    );
    const [t] = await db
      .insert(supportTickets)
      .values({
        subject: input.subject,
        isCrisis: input.isCrisis,
        priority: input.isCrisis ? "CRISIS" : "NORMAL",
        channel: "PHONE",
        callerPhone: input.callerPhone ?? null,
        clientId: input.clientId ?? null,
        assignedAgentId: req.user!.agentId ?? null,
        createdByUserId: req.user!.id,
        status: "IN_PROGRESS",
      })
      .returning();
    if (input.note)
      await db.insert(supportMessages).values({
        ticketId: t!.id,
        authorUserId: req.user!.id,
        body: encryptText(input.note)!,
        isInternal: true,
      });
    if (req.user!.agentId)
      await db
        .insert(callLogs)
        .values({ agentId: req.user!.agentId, direction: "INBOUND", status: "answered" });
    await audit(req, "ticket.phone_create", "support_ticket", t!.id);
    res.status(201).json(t);
  }),
);

supportRouter.post(
  "/agent/status",
  requireStaff,
  ah(async (req, res) => {
    const { online } = parse(z.object({ online: z.boolean() }), req.body);
    if (!req.user!.agentId) throw forbidden();
    await db.update(supportAgents).set({ isOnline: online }).where(eq(supportAgents.id, req.user!.agentId));
    res.json({ online });
  }),
);

// ---------- Socket handlers ----------
onSupportSocket((socket) => {
  const user = socket.data.user;
  if (STAFF.includes(user.role)) void socket.join("support:agents");
  socket.on("support:join", async ({ ticketId }: { ticketId: string }, ack?: (r: unknown) => void) => {
    try {
      await ticketForUser(user, ticketId);
      await socket.join(ticketRoom(ticketId));
      ack?.({ ok: true });
    } catch {
      ack?.({ ok: false });
    }
  });
  socket.on("support:typing", ({ ticketId }: { ticketId: string }) => {
    if (socket.rooms.has(ticketRoom(ticketId)))
      socket.to(ticketRoom(ticketId)).emit("support:typing", { ticketId });
  });
});
