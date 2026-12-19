// Client and professional review routes (FR-24).
import { reviewSchema } from "@healconnect/shared";
import { and, desc, eq, isNull } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { reviewReports, reviews } from "../../db/schema";
import { badRequest, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import {
  clientIdOf,
  professionalIdOf,
  requireAuth,
  requireClient,
  requireProfessional,
} from "../../middleware/auth";
import { createReview } from "./reviews.service";

export const reviewsRouter = Router();

reviewsRouter.post(
  "/reviews",
  requireClient,
  ah(async (req, res) => {
    const input = parse(reviewSchema, req.body);
    const r = await createReview(clientIdOf(req), input);
    res.status(201).json({ id: r.id, status: r.status });
  }),
);

reviewsRouter.get(
  "/pro/reviews",
  requireProfessional,
  ah(async (req, res) => {
    const rows = await db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        text: reviews.text,
        tags: reviews.tags,
        reply: reviews.reply,
        createdAt: reviews.createdAt,
      })
      .from(reviews)
      // Reviews of organization sessions belong to the organization (stage O6)
      .where(
        and(
          eq(reviews.professionalId, professionalIdOf(req)),
          eq(reviews.status, "APPROVED"),
          isNull(reviews.organizationId),
        ),
      )
      .orderBy(desc(reviews.createdAt));
    res.json(rows);
  }),
);

/** Professionals can reply once, politely (moderated by tone guidelines; admins can remove). */
reviewsRouter.post(
  "/pro/reviews/:id/reply",
  requireProfessional,
  ah(async (req, res) => {
    const { reply } = parse(z.object({ reply: z.string().trim().min(2).max(500) }), req.body);
    const [r] = await db
      .select()
      .from(reviews)
      .where(
        and(
          eq(reviews.id, req.params.id!),
          eq(reviews.professionalId, professionalIdOf(req)),
          isNull(reviews.organizationId),
        ),
      );
    if (!r) throw notFound();
    if (r.reply) throw badRequest("You already replied to this review", "ALREADY_REPLIED");
    await db.update(reviews).set({ reply, repliedAt: new Date() }).where(eq(reviews.id, r.id));
    res.json({ ok: true });
  }),
);

reviewsRouter.post(
  "/reviews/:id/report",
  requireAuth,
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }), req.body);
    const [r] = await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.id, req.params.id!));
    if (!r) throw notFound();
    await db
      .insert(reviewReports)
      .values({ reviewId: r.id, reporterUserId: req.user!.id, reason })
      .onConflictDoNothing();
    res.status(201).json({ ok: true });
  }),
);
