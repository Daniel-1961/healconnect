// In-app notification center (FR-22).
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { Router } from "express";
import { db } from "../../db";
import { notifications } from "../../db/schema";
import { ah } from "../../lib/validate";
import { requireAuth } from "../../middleware/auth";

export const notificationsRouter = Router();
notificationsRouter.use("/notifications", requireAuth);

notificationsRouter.get(
  "/notifications",
  ah(async (req, res) => {
    const items = await db.select().from(notifications).where(eq(notifications.userId, req.user!.id)).orderBy(desc(notifications.createdAt)).limit(50);
    const [{ unread }] = (await db
      .select({ unread: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, req.user!.id), isNull(notifications.readAt)))) as [{ unread: number }];
    res.json({
      unread,
      items: items.map((n) => ({ id: n.id, event: n.event, title: n.title, body: n.body, link: n.link, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString() })),
    });
  }),
);

notificationsRouter.post(
  "/notifications/read-all",
  ah(async (req, res) => {
    await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, req.user!.id), isNull(notifications.readAt)));
    res.status(204).end();
  }),
);

notificationsRouter.post(
  "/notifications/:id/read",
  ah(async (req, res) => {
    await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.id, req.params.id!), eq(notifications.userId, req.user!.id)));
    res.status(204).end();
  }),
);
