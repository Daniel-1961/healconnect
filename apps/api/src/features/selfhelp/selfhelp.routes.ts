// Self-help content and self-checks (FR-27, Prompt 19).
// Public: published articles and videos in en/am/om. Admin: a small CMS.
// Self-checks are scored in the browser; a signed-in client may choose to save the result (score and band only).
import { SELF_CHECKS, scoreSelfCheck } from "@healconnect/shared";
import { randomUUID } from "node:crypto";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { contentArticles, professionals, selfCheckResults } from "../../db/schema";
import { audit } from "../../lib/audit";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { clientIdOf, requireAdmin, requireClient } from "../../middleware/auth";

export const selfHelpRouter = Router();

export const CATEGORIES = ["anxiety", "depression", "stress", "sleep", "relationships", "grief"] as const;
const LOCALES = ["en", "am", "om"] as const;

/** About 200 words a minute; Ethiopic text is counted by characters. */
export function readingMinutes(body: string) {
  const words = body.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

const listFields = {
  id: contentArticles.id,
  slug: contentArticles.slug,
  locale: contentArticles.locale,
  kind: contentArticles.kind,
  title: contentArticles.title,
  summary: contentArticles.summary,
  coverUrl: contentArticles.coverUrl,
  category: contentArticles.category,
  readingMinutes: contentArticles.readingMinutes,
  publishedAt: contentArticles.publishedAt,
};

// ---------- Public ----------
selfHelpRouter.get(
  "/self-help/articles",
  ah(async (req, res) => {
    const q = parse(
      z.object({
        locale: z.enum(LOCALES).default("en"),
        category: z.enum(CATEGORIES).optional(),
        q: z.string().trim().max(80).optional(),
      }),
      req.query,
    );
    const rows = await db
      .select(listFields)
      .from(contentArticles)
      .where(
        and(
          eq(contentArticles.status, "PUBLISHED"),
          eq(contentArticles.locale, q.locale),
          q.category ? eq(contentArticles.category, q.category) : undefined,
          q.q
            ? or(
                ilike(contentArticles.title, `%${q.q}%`),
                ilike(contentArticles.summary, `%${q.q}%`),
                ilike(contentArticles.body, `%${q.q}%`),
              )
            : undefined,
        ),
      )
      .orderBy(desc(contentArticles.publishedAt))
      .limit(60);
    res.setHeader("Cache-Control", "public, max-age=120");
    res.json(rows);
  }),
);

selfHelpRouter.get(
  "/self-help/articles/:slug",
  ah(async (req, res) => {
    const { locale } = parse(z.object({ locale: z.enum(LOCALES).default("en") }), req.query);
    const [a] = await db
      .select({
        article: contentArticles,
        reviewer: professionals.fullName,
        reviewerTitle: professionals.title,
      })
      .from(contentArticles)
      .leftJoin(professionals, eq(professionals.id, contentArticles.reviewedByProfessionalId))
      .where(and(eq(contentArticles.slug, req.params.slug!), eq(contentArticles.status, "PUBLISHED")));
    if (!a) throw notFound("We could not find this article", "ARTICLE_NOT_FOUND");
    // Same article in the reader's language, if it exists
    let article = a.article;
    if (article.locale !== locale) {
      const [tr] = await db
        .select()
        .from(contentArticles)
        .where(
          and(
            eq(contentArticles.translationGroup, article.translationGroup),
            eq(contentArticles.locale, locale),
            eq(contentArticles.status, "PUBLISHED"),
          ),
        );
      if (tr) article = tr;
    }
    const translations = await db
      .select({ locale: contentArticles.locale, slug: contentArticles.slug })
      .from(contentArticles)
      .where(
        and(
          eq(contentArticles.translationGroup, article.translationGroup),
          eq(contentArticles.status, "PUBLISHED"),
        ),
      );
    res.setHeader("Cache-Control", "public, max-age=120");
    res.json({
      id: article.id,
      slug: article.slug,
      locale: article.locale,
      kind: article.kind,
      title: article.title,
      summary: article.summary,
      coverUrl: article.coverUrl,
      videoUrl: article.videoUrl,
      body: article.body,
      category: article.category,
      readingMinutes: article.readingMinutes,
      publishedAt: article.publishedAt?.toISOString() ?? null,
      reviewedBy: a.reviewer ? [a.reviewerTitle, a.reviewer].filter(Boolean).join(" ") : null,
      translations,
    });
  }),
);

// ---------- Self-check results (optional save) ----------
selfHelpRouter.post(
  "/self-checks",
  ...requireClient,
  ah(async (req, res) => {
    const input = parse(
      z.object({ tool: z.enum(["phq9", "gad7"]), answers: z.array(z.number().int().min(0).max(3)).max(9) }),
      req.body,
    );
    let result;
    try {
      result = scoreSelfCheck(SELF_CHECKS[input.tool], input.answers); // never trust a score sent by the browser
    } catch {
      throw badRequest("Answers do not match this self-check", "ANSWERS_MISMATCH");
    }
    // Only score and band are kept. Individual answers are not stored.
    const [row] = await db
      .insert(selfCheckResults)
      .values({ clientId: clientIdOf(req), tool: result.tool, score: result.score, band: result.band })
      .returning();
    res.status(201).json({ id: row!.id, ...result, createdAt: row!.createdAt.toISOString() });
  }),
);

selfHelpRouter.get(
  "/self-checks",
  ...requireClient,
  ah(async (req, res) => {
    const rows = await db
      .select()
      .from(selfCheckResults)
      .where(eq(selfCheckResults.clientId, clientIdOf(req)))
      .orderBy(desc(selfCheckResults.createdAt))
      .limit(50);
    res.json(
      rows.map((r) => ({
        id: r.id,
        tool: r.tool,
        score: r.score,
        band: r.band,
        createdAt: r.createdAt.toISOString(),
      })),
    );
  }),
);

selfHelpRouter.delete(
  "/self-checks/:id",
  ...requireClient,
  ah(async (req, res) => {
    await db
      .delete(selfCheckResults)
      .where(and(eq(selfCheckResults.id, req.params.id!), eq(selfCheckResults.clientId, clientIdOf(req))));
    res.status(204).end();
  }),
);

// ---------- Admin CMS ----------
const articleInput = z.object({
  locale: z.enum(LOCALES),
  slug: z.string().regex(/^[a-z0-9-]{3,80}$/, "Use small letters, numbers and dashes"),
  kind: z.enum(["ARTICLE", "VIDEO"]).default("ARTICLE"),
  title: z.string().trim().min(3).max(140),
  summary: z.string().trim().max(300).nullable().optional(),
  coverUrl: z.string().url().nullable().optional(),
  videoUrl: z.string().url().nullable().optional(),
  body: z.string().trim().min(1).max(40_000),
  category: z.enum(CATEGORIES),
  readingMinutes: z.number().int().min(1).max(60).optional(),
  reviewedByProfessionalId: z.string().uuid().nullable().optional(),
  translationOf: z.string().uuid().optional(), // id of the article this one translates
});

selfHelpRouter.get(
  "/admin/content",
  ...requireAdmin,
  ah(async (_req, res) => {
    const rows = await db
      .select({
        ...listFields,
        status: contentArticles.status,
        translationGroup: contentArticles.translationGroup,
        updatedAt: contentArticles.updatedAt,
        reviewer: professionals.fullName,
      })
      .from(contentArticles)
      .leftJoin(professionals, eq(professionals.id, contentArticles.reviewedByProfessionalId))
      .orderBy(desc(contentArticles.updatedAt))
      .limit(300);
    res.json(rows);
  }),
);

selfHelpRouter.get(
  "/admin/content/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const [a] = await db.select().from(contentArticles).where(eq(contentArticles.id, req.params.id!));
    if (!a) throw notFound();
    res.json(a);
  }),
);

async function assertReviewer(id: string | null | undefined) {
  if (!id) return;
  const [p] = await db
    .select({ status: professionals.status })
    .from(professionals)
    .where(eq(professionals.id, id));
  if (!p || p.status !== "APPROVED")
    throw badRequest("The reviewer must be an approved professional", "REVIEWER_NOT_APPROVED");
}

selfHelpRouter.post(
  "/admin/content",
  ...requireAdmin,
  ah(async (req, res) => {
    const { translationOf, ...input } = parse(articleInput, req.body);
    await assertReviewer(input.reviewedByProfessionalId);
    let translationGroup: string = randomUUID();
    if (translationOf) {
      const [src] = await db
        .select({ group: contentArticles.translationGroup })
        .from(contentArticles)
        .where(eq(contentArticles.id, translationOf));
      if (!src) throw notFound("Original article not found", "ARTICLE_NOT_FOUND");
      const [dup] = await db
        .select({ id: contentArticles.id })
        .from(contentArticles)
        .where(
          and(eq(contentArticles.translationGroup, src.group), eq(contentArticles.locale, input.locale)),
        );
      if (dup) throw conflict("This article already has a version in this language", "TRANSLATION_EXISTS");
      translationGroup = src.group;
    }
    const [taken] = await db
      .select({ id: contentArticles.id })
      .from(contentArticles)
      .where(and(eq(contentArticles.locale, input.locale), eq(contentArticles.slug, input.slug)));
    if (taken) throw conflict("This link name is taken in this language", "SLUG_TAKEN");
    const [a] = await db
      .insert(contentArticles)
      .values({
        ...input,
        translationGroup,
        readingMinutes: input.readingMinutes ?? readingMinutes(input.body),
        status: "DRAFT",
      })
      .returning();
    await audit(req, "content.create", "content_article", a!.id);
    res.status(201).json(a);
  }),
);

selfHelpRouter.patch(
  "/admin/content/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(articleInput.omit({ translationOf: true, locale: true }).partial(), req.body);
    await assertReviewer(input.reviewedByProfessionalId);
    const patch = {
      ...input,
      ...(input.body && !input.readingMinutes ? { readingMinutes: readingMinutes(input.body) } : {}),
      updatedAt: new Date(),
    };
    const [a] = await db
      .update(contentArticles)
      .set(patch)
      .where(eq(contentArticles.id, req.params.id!))
      .returning();
    if (!a) throw notFound();
    await audit(req, "content.update", "content_article", a.id);
    res.json(a);
  }),
);

/** Publishing needs a reviewer: health content must be checked by a professional (FR-27). */
selfHelpRouter.post(
  "/admin/content/:id/status",
  ...requireAdmin,
  ah(async (req, res) => {
    const { status } = parse(z.object({ status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]) }), req.body);
    const [a] = await db.select().from(contentArticles).where(eq(contentArticles.id, req.params.id!));
    if (!a) throw notFound();
    if (status === "PUBLISHED" && !a.reviewedByProfessionalId)
      throw badRequest("Choose the professional who reviewed this before publishing", "NEEDS_REVIEWER");
    await db
      .update(contentArticles)
      .set({
        status,
        publishedAt: status === "PUBLISHED" ? (a.publishedAt ?? new Date()) : a.publishedAt,
        updatedAt: new Date(),
      })
      .where(eq(contentArticles.id, a.id));
    await audit(req, `content.${status.toLowerCase()}`, "content_article", a.id);
    res.json({ ok: true });
  }),
);

selfHelpRouter.delete(
  "/admin/content/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    await db.delete(contentArticles).where(eq(contentArticles.id, req.params.id!));
    await audit(req, "content.delete", "content_article", req.params.id!);
    res.status(204).end();
  }),
);
