// Audit log: who viewed or changed what (SRS 6 "Full audit log of who opened which client file").
import type { Request } from "express";
import { db } from "../db";
import { auditLogs } from "../db/schema";
import { logger } from "./logger";

export async function audit(
  req: Request | null,
  action: string,
  entityType: string,
  entityId?: string | null,
  metadata?: Record<string, unknown>,
  actorUserId?: string | null,
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorUserId: actorUserId ?? req?.user?.id ?? null,
      action,
      entityType,
      entityId: entityId ?? null,
      ip: req?.ip ?? null,
      metadata: metadata ?? null,
    });
  } catch (err) {
    logger.error({ err: (err as Error).message, action }, "audit write failed");
  }
}
