// Organizations, stage O4: shifts, closed days and prices (owner and managers), going live (owner), and the
// public list, page and free times. Booking an organization comes in stage O5.
import {
  LANGUAGE_CODES,
  ORG_SESSION_TYPES,
  formatEthiopian,
  orgClosureSchema,
  orgFeesSchema,
  orgSearchSchema,
  orgShiftsSchema,
  slotsQuerySchema,
  type OrgCalendarDto,
  type OrgLiveDto,
  type PublicOrgDto,
  type SlotDayDto,
} from "@healconnect/shared";
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  organizationClosures,
  organizationFees,
  organizationMembers,
  organizationShifts,
  organizations,
  professionals,
  reviews,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { localeOf } from "../../lib/locale";
import { ah, parse } from "../../lib/validate";
import { addDays } from "../scheduling/slots";
import { isPublic, liveMissing, orgFees, orgSlots, publicCard } from "./calendar.service";
import { ctx, requireOrgStaff, requireOwner } from "./people.routes";

export const orgCalendarRouter = Router();

const iso = (d: Date | null) => (d ? d.toISOString() : null);

// ---------- Calendar (owner and managers) ----------

async function calendarDto(organizationId: string): Promise<OrgCalendarDto> {
  const [members, shifts, closures] = await Promise.all([
    db
      .select({
        professionalId: professionals.id,
        fullName: professionals.fullName,
        title: professionals.title,
        photoUrl: professionals.photoUrl,
      })
      .from(organizationMembers)
      .innerJoin(professionals, eq(professionals.id, organizationMembers.professionalId))
      .where(
        and(eq(organizationMembers.organizationId, organizationId), eq(organizationMembers.status, "ACTIVE")),
      )
      .orderBy(asc(professionals.fullName)),
    db
      .select()
      .from(organizationShifts)
      .where(eq(organizationShifts.organizationId, organizationId))
      .orderBy(asc(organizationShifts.weekday), asc(organizationShifts.startTime)),
    db
      .select()
      .from(organizationClosures)
      .where(
        and(
          eq(organizationClosures.organizationId, organizationId),
          // Past closures are not interesting any more
          sql`${organizationClosures.endDate} >= (now() at time zone 'Africa/Addis_Ababa')::date`,
        ),
      )
      .orderBy(asc(organizationClosures.startDate)),
  ]);
  return {
    members: members.map((m) => ({
      ...m,
      shifts: shifts
        .filter((s) => s.professionalId === m.professionalId)
        .map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime })),
    })),
    closures: closures.map((c) => ({
      id: c.id,
      startDate: c.startDate,
      endDate: c.endDate,
      reason: c.reason,
    })),
  };
}

orgCalendarRouter.get(
  "/org/calendar",
  ...requireOrgStaff,
  ah(async (_req, res) => {
    res.json(await calendarDto(ctx(res).org.id));
  }),
);

/** Replace one member's shifts. Only active members get shifts. */
orgCalendarRouter.put(
  "/org/calendar/members/:professionalId/shifts",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const { shifts } = parse(orgShiftsSchema, req.body);
    const [m] = await db
      .select({ id: organizationMembers.id })
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, c.org.id),
          eq(organizationMembers.professionalId, req.params.professionalId!),
          eq(organizationMembers.status, "ACTIVE"),
        ),
      );
    if (!m) throw notFound("This professional is not a member", "NOT_A_MEMBER");
    await db.transaction(async (tx) => {
      await tx
        .delete(organizationShifts)
        .where(
          and(
            eq(organizationShifts.organizationId, c.org.id),
            eq(organizationShifts.professionalId, req.params.professionalId!),
          ),
        );
      if (shifts.length)
        await tx.insert(organizationShifts).values(
          shifts.map((s) => ({
            organizationId: c.org.id,
            professionalId: req.params.professionalId!,
            weekday: s.weekday,
            startTime: s.startTime,
            endTime: s.endTime,
          })),
        );
    });
    await audit(req, "org.shifts_set", "organization", c.org.id, {
      professionalId: req.params.professionalId,
      count: shifts.length,
    });
    res.json(await calendarDto(c.org.id));
  }),
);

orgCalendarRouter.post(
  "/org/calendar/closures",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const input = parse(orgClosureSchema, req.body);
    await db.insert(organizationClosures).values({
      organizationId: c.org.id,
      startDate: input.startDate,
      endDate: input.endDate,
      reason: input.reason?.trim() || null,
    });
    await audit(req, "org.closure_add", "organization", c.org.id, input);
    res.status(201).json(await calendarDto(c.org.id));
  }),
);

orgCalendarRouter.delete(
  "/org/calendar/closures/:id",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const [gone] = await db
      .delete(organizationClosures)
      .where(
        and(eq(organizationClosures.id, req.params.id!), eq(organizationClosures.organizationId, c.org.id)),
      )
      .returning({ id: organizationClosures.id });
    if (!gone) throw notFound();
    await audit(req, "org.closure_remove", "organization", c.org.id, { id: gone.id });
    res.json(await calendarDto(c.org.id));
  }),
);

// ---------- Prices (owner and managers) ----------

orgCalendarRouter.get(
  "/org/fees",
  ...requireOrgStaff,
  ah(async (_req, res) => {
    res.json(await orgFees(ctx(res).org.id));
  }),
);

orgCalendarRouter.put(
  "/org/fees",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const { fees } = parse(orgFeesSchema, req.body);
    await db.transaction(async (tx) => {
      await tx.delete(organizationFees).where(eq(organizationFees.organizationId, c.org.id));
      if (fees.length)
        await tx.insert(organizationFees).values(fees.map((f) => ({ ...f, organizationId: c.org.id })));
    });
    await audit(req, "org.fees_set", "organization", c.org.id, { count: fees.length });
    res.json(await orgFees(c.org.id));
  }),
);

// ---------- Going live (owner) ----------

async function liveDto(org: typeof organizations.$inferSelect): Promise<OrgLiveDto> {
  return { isLive: org.isLive, liveAt: iso(org.liveAt), missing: await liveMissing(org) };
}

orgCalendarRouter.get(
  "/org/live",
  ...requireOrgStaff,
  ah(async (_req, res) => {
    res.json(await liveDto(ctx(res).org));
  }),
);

orgCalendarRouter.put(
  "/org/live",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const { live } = parse(z.object({ live: z.boolean() }), req.body);
    if (live) {
      const missing = await liveMissing(c.org);
      if (missing.length) throw conflict("Not ready to go live yet", "ORG_NOT_READY", { missing });
    }
    const [next] = await db
      .update(organizations)
      .set(live ? { isLive: true, liveAt: c.org.isLive ? c.org.liveAt : new Date() } : { isLive: false })
      .where(eq(organizations.id, c.org.id))
      .returning();
    await audit(req, live ? "org.go_live" : "org.go_offline", "organization", c.org.id);
    res.json(await liveDto(next!));
  }),
);

// ---------- Public ----------

/** Organizations in Find: approved and live ones only, supporting search, filters and sorting. */
orgCalendarRouter.get(
  "/organizations",
  ah(async (req, res) => {
    const q = parse(orgSearchSchema, req.query);
    const now = new Date();
    const conds: SQL[] = [
      eq(organizations.status, "APPROVED"),
      eq(organizations.isLive, true),
      isNull(organizations.pausedAt),
      gt(organizations.paidUntil, now),
    ];
    if (q.q) {
      const pattern = `%${q.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
      conds.push(or(ilike(organizations.name, pattern), ilike(organizations.description, pattern))!);
    }
    if (q.language) {
      const langs = q.language
        .split(",")
        .map((x) => x.trim())
        .filter((x): x is (typeof LANGUAGE_CODES)[number] =>
          (LANGUAGE_CODES as readonly string[]).includes(x),
        );
      if (langs.length > 0) {
        conds.push(
          sql`${organizations.languages} && ARRAY[${sql.join(
            langs.map((l) => sql`${l}`),
            sql`, `,
          )}]::text[]`,
        );
      }
    }
    if (q.sessionType) {
      const stypes = q.sessionType
        .split(",")
        .map((x) => x.trim())
        .filter((x): x is (typeof ORG_SESSION_TYPES)[number] =>
          (ORG_SESSION_TYPES as readonly string[]).includes(x),
        );
      if (stypes.length > 0) {
        conds.push(
          sql`EXISTS (SELECT 1 FROM ${organizationFees} WHERE ${organizationFees.organizationId} = ${organizations.id} AND ${inArray(organizationFees.sessionType, stypes)})`,
        );
      }
    }
    if (q.minRating != null && q.minRating > 0) {
      conds.push(gte(organizations.ratingAvg, q.minRating));
    }
    const where = and(...conds);
    const minPriceAsc = sql<number>`COALESCE((SELECT min(${organizationFees.priceEtb}) FROM ${organizationFees} WHERE ${organizationFees.organizationId} = ${organizations.id}), 2147483647)`;
    const minPriceDesc = sql<number>`COALESCE((SELECT min(${organizationFees.priceEtb}) FROM ${organizationFees} WHERE ${organizationFees.organizationId} = ${organizations.id}), -1)`;
    const orderBy =
      q.sort === "rating"
        ? [desc(organizations.ratingAvg), desc(organizations.ratingCount), desc(organizations.liveAt)]
        : q.sort === "price_asc"
          ? [asc(minPriceAsc), desc(organizations.liveAt)]
          : q.sort === "price_desc"
            ? [desc(minPriceDesc), desc(organizations.liveAt)]
            : [desc(organizations.liveAt)];
    const [rows, [total]] = await Promise.all([
      db
        .select()
        .from(organizations)
        .where(where)
        .orderBy(...orderBy)
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(organizations).where(where),
    ]);
    const items = await Promise.all(rows.map((o) => publicCard(o, now)));
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json({ items, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize });
  }),
);

async function publicOrg(slug: string) {
  const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug));
  if (!org || !isPublic(org)) throw notFound("We could not find this organization", "ORG_NOT_FOUND");
  return org;
}

orgCalendarRouter.get(
  "/organizations/:slug",
  ah(async (req, res) => {
    const org = await publicOrg(req.params.slug!);
    const approved = and(eq(reviews.organizationId, org.id), eq(reviews.status, "APPROVED"));
    const [card, fees, [members], latest, tagRows] = await Promise.all([
      publicCard(org),
      orgFees(org.id),
      db
        .select({ n: count() })
        .from(organizationMembers)
        .where(and(eq(organizationMembers.organizationId, org.id), eq(organizationMembers.status, "ACTIVE"))),
      // Stage O6: the organization's reviews. Which member gave the session is never shown.
      db
        .select({
          id: reviews.id,
          rating: reviews.rating,
          text: reviews.text,
          tags: reviews.tags,
          reply: reviews.reply,
          repliedAt: reviews.repliedAt,
          createdAt: reviews.createdAt,
        })
        .from(reviews)
        .where(approved)
        .orderBy(desc(reviews.createdAt))
        .limit(5),
      db.execute<{ tag: string; n: number }>(
        sql`SELECT unnest(tags) AS tag, count(*)::int AS n FROM ${reviews} WHERE ${reviews.organizationId} = ${org.id} AND ${reviews.status} = 'APPROVED' GROUP BY 1`,
      ),
    ]);
    const dto: PublicOrgDto = {
      ...card,
      fees,
      memberCount: members?.n ?? 0,
      approvedAt: iso(org.approvedAt),
      reviewSummary: {
        average: org.ratingAvg,
        count: org.ratingCount,
        tags: Object.fromEntries(tagRows.rows.map((r) => [r.tag, r.n])),
      },
      latestReviews: latest.map((r) => ({
        ...r,
        repliedAt: iso(r.repliedAt),
        createdAt: r.createdAt.toISOString(),
      })),
    };
    res.json(dto);
  }),
);

/** Free times for one session length. Which member is free stays private. */
orgCalendarRouter.get(
  "/organizations/:slug/slots",
  ah(async (req, res) => {
    const q = parse(slotsQuerySchema.omit({ facilityId: true }), req.query);
    const org = await publicOrg(req.params.slug!);
    const fees = await orgFees(org.id);
    if (!fees.some((f) => f.durationMinutes === q.durationMinutes))
      throw badRequest("This organization does not offer that session length", "DURATION_NOT_OFFERED");
    const locale = localeOf(req);
    const days: SlotDayDto[] = (await orgSlots(org.id, q.from, q.days, q.durationMinutes)).map((d) => ({
      date: d.date,
      ethiopianDate: formatEthiopian(new Date(`${d.date}T12:00:00+03:00`), locale),
      slots: d.slots.map((s) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() })),
    }));
    res.json({ timezone: "Africa/Addis_Ababa", days, to: addDays(q.from, q.days - 1) });
  }),
);
