// Hospital and clinic partnerships (FR-23, Prompt 18).
// Public facility pages, facility admin tools (staff list, OPD hours, bookings) and platform admin management.
import type { FacilityCardDto, FacilityDto, OpdHoursDto } from "@healconnect/shared";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { type RequestHandler, Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  bookings,
  clients,
  facilityAdmins,
  facilityProfessionals,
  opdSchedules,
  partnerFacilities,
  professionals,
  users,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { conflict, forbidden, notFound } from "../../lib/errors";
import { localeOf } from "../../lib/locale";
import { ah, parse } from "../../lib/validate";
import { requireAdmin, requireRole } from "../../middleware/auth";
import { hashPassword } from "../auth/auth.service";
import { computeNextAvailable, loadCards } from "../discovery/discovery.service";

export const facilitiesRouter = Router();

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const facilityInput = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().regex(/^[a-z0-9-]{3,60}$/),
  address: z.string().trim().min(3).max(200),
  city: z.string().trim().min(2).max(60),
  phone: z.string().regex(/^\+?[0-9 ]{6,20}$/),
  logoUrl: z.string().url().nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  services: z.array(z.string().trim().min(2).max(60)).max(30).default([]),
  openingHours: z.record(z.string().max(20), z.string().max(60)).nullable().optional(),
  isInternational: z.boolean().default(false),
  offersVideoFollowUp: z.boolean().default(false),
});
// What a facility admin may change about their own facility (not name, slug or partner type)
const selfEdit = facilityInput
  .pick({
    address: true,
    phone: true,
    logoUrl: true,
    latitude: true,
    longitude: true,
    services: true,
    openingHours: true,
    offersVideoFollowUp: true,
  })
  .partial();

async function staffCounts(ids: string[]) {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ facilityId: facilityProfessionals.facilityId, n: sql<number>`count(*)::int` })
    .from(facilityProfessionals)
    .innerJoin(professionals, eq(professionals.id, facilityProfessionals.professionalId))
    .where(
      and(
        inArray(facilityProfessionals.facilityId, ids),
        eq(professionals.status, "APPROVED"),
        eq(professionals.isActive, true),
      ),
    )
    .groupBy(facilityProfessionals.facilityId);
  return new Map(rows.map((r) => [r.facilityId, r.n]));
}

function toCard(f: typeof partnerFacilities.$inferSelect, staffCount: number): FacilityCardDto {
  return {
    id: f.id,
    slug: f.slug,
    name: f.name,
    logoUrl: f.logoUrl,
    city: f.city,
    services: f.services,
    isInternational: f.isInternational,
    offersVideoFollowUp: f.offersVideoFollowUp,
    staffCount,
  };
}

async function facilityDetail(
  f: typeof partnerFacilities.$inferSelect,
  locale: ReturnType<typeof localeOf>,
  onlyApproved = true,
): Promise<FacilityDto> {
  const links = await db
    .select({ id: professionals.id })
    .from(facilityProfessionals)
    .innerJoin(professionals, eq(professionals.id, facilityProfessionals.professionalId))
    .where(
      and(
        eq(facilityProfessionals.facilityId, f.id),
        ...(onlyApproved ? [eq(professionals.status, "APPROVED"), eq(professionals.isActive, true)] : []),
      ),
    );
  const ids = links.map((l) => l.id);
  const staff = await loadCards(ids, locale, await computeNextAvailable(ids, new Date()));
  const opd: OpdHoursDto[] = (
    await db
      .select()
      .from(opdSchedules)
      .where(eq(opdSchedules.facilityId, f.id))
      .orderBy(asc(opdSchedules.weekday), asc(opdSchedules.startTime))
  )
    .filter((o) => ids.includes(o.professionalId))
    .map((o) => ({
      professionalId: o.professionalId,
      weekday: o.weekday,
      startTime: o.startTime,
      endTime: o.endTime,
    }));
  return {
    ...toCard(f, staff.length),
    address: f.address,
    phone: f.phone,
    latitude: f.latitude,
    longitude: f.longitude,
    openingHours: f.openingHours ?? null,
    staff,
    opd,
  };
}

// ---------- Public ----------
facilitiesRouter.get(
  "/facilities",
  ah(async (req, res) => {
    const q = parse(
      z.object({ city: z.string().max(60).optional(), international: z.enum(["true", "false"]).optional() }),
      req.query,
    );
    const rows = await db
      .select()
      .from(partnerFacilities)
      .where(
        and(
          eq(partnerFacilities.isActive, true),
          q.city ? eq(partnerFacilities.city, q.city) : undefined,
          q.international ? eq(partnerFacilities.isInternational, q.international === "true") : undefined,
        ),
      )
      .orderBy(asc(partnerFacilities.isInternational), asc(partnerFacilities.name));
    const counts = await staffCounts(rows.map((r) => r.id));
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json(rows.map((r) => toCard(r, counts.get(r.id) ?? 0)));
  }),
);

facilitiesRouter.get(
  "/facilities/:slug",
  ah(async (req, res) => {
    const [f] = await db
      .select()
      .from(partnerFacilities)
      .where(and(eq(partnerFacilities.slug, req.params.slug!), eq(partnerFacilities.isActive, true)));
    if (!f) throw notFound("We could not find this facility", "FACILITY_NOT_FOUND");
    res.json(await facilityDetail(f, localeOf(req)));
  }),
);

// ---------- Facility admin (own facility only) ----------
const requireFacilityAdmin: RequestHandler[] = [
  ...requireRole("FACILITY_ADMIN"),
  ah(async (req, _res, next) => {
    const [fa] = await db.select().from(facilityAdmins).where(eq(facilityAdmins.userId, req.user!.id));
    if (!fa) throw forbidden("No facility linked to this account", "NO_FACILITY_LINKED");
    (req as FacilityRequest).facilityId = fa.facilityId;
    next();
  }),
];
// Facility id for this request, set by requireFacilityAdmin
type FacilityRequest = Express.Request & { facilityId?: string };
const myFacility = (req: Express.Request) => (req as FacilityRequest).facilityId!;

facilitiesRouter.get(
  "/facility/me",
  ...requireFacilityAdmin,
  ah(async (req, res) => {
    const [f] = await db
      .select()
      .from(partnerFacilities)
      .where(eq(partnerFacilities.id, myFacility(req)));
    res.json(await facilityDetail(f!, localeOf(req), false));
  }),
);

facilitiesRouter.patch(
  "/facility/me",
  ...requireFacilityAdmin,
  ah(async (req, res) => {
    const input = parse(selfEdit, req.body);
    await db
      .update(partnerFacilities)
      .set(input)
      .where(eq(partnerFacilities.id, myFacility(req)));
    await audit(req, "facility.update", "partner_facility", myFacility(req));
    res.json({ ok: true });
  }),
);

/** Add a professional to the staff list by their profile link or email. Only approved professionals. */
facilitiesRouter.post(
  "/facility/staff",
  ...requireFacilityAdmin,
  ah(async (req, res) => {
    const { identifier } = parse(z.object({ identifier: z.string().trim().min(3).max(120) }), req.body);
    const slug = identifier.replace(/^.*\/(professionals|p)\//, "").replace(/\/$/, "");
    const [p] = await db
      .select({ id: professionals.id, status: professionals.status })
      .from(professionals)
      .innerJoin(users, eq(users.id, professionals.userId))
      .where(
        identifier.includes("@") ? eq(users.email, identifier.toLowerCase()) : eq(professionals.slug, slug),
      );
    if (!p || p.status !== "APPROVED")
      throw notFound("No approved professional found", "PROFESSIONAL_NOT_FOUND");
    await db
      .insert(facilityProfessionals)
      .values({ facilityId: myFacility(req), professionalId: p.id })
      .onConflictDoNothing();
    await audit(req, "facility.staff_add", "professional", p.id);
    res.status(201).json({ professionalId: p.id });
  }),
);

facilitiesRouter.delete(
  "/facility/staff/:professionalId",
  ...requireFacilityAdmin,
  ah(async (req, res) => {
    const fid = myFacility(req);
    const pid = req.params.professionalId!;
    await db
      .delete(opdSchedules)
      .where(and(eq(opdSchedules.facilityId, fid), eq(opdSchedules.professionalId, pid)));
    await db
      .delete(facilityProfessionals)
      .where(and(eq(facilityProfessionals.facilityId, fid), eq(facilityProfessionals.professionalId, pid)));
    await audit(req, "facility.staff_remove", "professional", pid);
    res.json({ ok: true });
  }),
);

/** Replace one professional's OPD hours at this facility. Empty list = use their normal hours. */
facilitiesRouter.put(
  "/facility/opd/:professionalId",
  ...requireFacilityAdmin,
  ah(async (req, res) => {
    const fid = myFacility(req);
    const pid = req.params.professionalId!;
    const { hours } = parse(
      z.object({
        hours: z
          .array(
            z
              .object({ weekday: z.number().int().min(0).max(6), startTime: time, endTime: time })
              .refine((h) => h.startTime < h.endTime, "End must be after start"),
          )
          .max(28),
      }),
      req.body,
    );
    const [link] = await db
      .select()
      .from(facilityProfessionals)
      .where(and(eq(facilityProfessionals.facilityId, fid), eq(facilityProfessionals.professionalId, pid)));
    if (!link) throw notFound("This professional is not on your staff list", "NOT_ON_STAFF");
    await db.transaction(async (tx) => {
      await tx
        .delete(opdSchedules)
        .where(and(eq(opdSchedules.facilityId, fid), eq(opdSchedules.professionalId, pid)));
      if (hours.length)
        await tx
          .insert(opdSchedules)
          .values(hours.map((h) => ({ ...h, facilityId: fid, professionalId: pid })));
    });
    await audit(req, "facility.opd_update", "professional", pid, { count: hours.length });
    res.json({ ok: true });
  }),
);

/** Bookings at this facility. Nickname only unless the client shared their real name (FR-16). No notes, no health data. */
facilitiesRouter.get(
  "/facility/bookings",
  ...requireFacilityAdmin,
  ah(async (req, res) => {
    const q = parse(
      z.object({ from: z.string().date().optional(), to: z.string().date().optional() }),
      req.query,
    );
    const from = q.from ? new Date(`${q.from}T00:00:00+03:00`) : new Date(Date.now() - 86_400_000);
    const to = q.to ? new Date(`${q.to}T23:59:59+03:00`) : new Date(Date.now() + 30 * 86_400_000);
    const rows = await db
      .select({
        id: bookings.id,
        startsAt: bookings.startsAt,
        durationMinutes: bookings.durationMinutes,
        sessionType: bookings.sessionType,
        status: bookings.status,
        kind: bookings.kind,
        shareRealName: bookings.shareRealName,
        nickname: clients.nickname,
        fullName: clients.fullName,
        professional: professionals.fullName,
      })
      .from(bookings)
      .innerJoin(clients, eq(clients.id, bookings.clientId))
      .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
      .where(
        and(
          eq(bookings.facilityId, myFacility(req)),
          gte(bookings.startsAt, from),
          lte(bookings.startsAt, to),
          inArray(bookings.status, ["PENDING_ACCEPT", "CONFIRMED", "COMPLETED", "NO_SHOW", "CANCELLED"]),
        ),
      )
      .orderBy(asc(bookings.startsAt))
      .limit(500);
    res.json(
      rows.map(({ shareRealName, nickname, fullName, ...r }) => ({
        ...r,
        startsAt: r.startsAt.toISOString(),
        client: shareRealName && fullName ? fullName : nickname,
      })),
    );
  }),
);

// ---------- Platform admin ----------
facilitiesRouter.get(
  "/admin/facilities",
  ...requireAdmin,
  ah(async (_req, res) => {
    const rows = await db.select().from(partnerFacilities).orderBy(asc(partnerFacilities.name));
    const counts = await staffCounts(rows.map((r) => r.id));
    const admins = await db
      .select({ facilityId: facilityAdmins.facilityId, email: users.email })
      .from(facilityAdmins)
      .innerJoin(users, eq(users.id, facilityAdmins.userId));
    res.json(
      rows.map((r) => ({
        ...toCard(r, counts.get(r.id) ?? 0),
        isActive: r.isActive,
        address: r.address,
        phone: r.phone,
        admins: admins.filter((a) => a.facilityId === r.id).map((a) => a.email),
      })),
    );
  }),
);

facilitiesRouter.post(
  "/admin/facilities",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(facilityInput, req.body);
    const [exists] = await db
      .select({ id: partnerFacilities.id })
      .from(partnerFacilities)
      .where(eq(partnerFacilities.slug, input.slug));
    if (exists) throw conflict("This link name is taken", "SLUG_TAKEN");
    const [f] = await db.insert(partnerFacilities).values(input).returning();
    await audit(req, "facility.create", "partner_facility", f!.id);
    res.status(201).json(f);
  }),
);

facilitiesRouter.patch(
  "/admin/facilities/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(facilityInput.partial().extend({ isActive: z.boolean().optional() }), req.body);
    const [f] = await db
      .update(partnerFacilities)
      .set(input)
      .where(eq(partnerFacilities.id, req.params.id!))
      .returning();
    if (!f) throw notFound();
    await audit(req, "facility.update", "partner_facility", f.id, input);
    res.json(f);
  }),
);

/** Create a facility admin account. They set up two-step login at first login (staff rule). */
facilitiesRouter.post(
  "/admin/facilities/:id/admins",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(
      z.object({ email: z.string().email().toLowerCase(), tempPassword: z.string().min(10).max(100) }),
      req.body,
    );
    const [f] = await db
      .select({ id: partnerFacilities.id })
      .from(partnerFacilities)
      .where(eq(partnerFacilities.id, req.params.id!));
    if (!f) throw notFound();
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (exists) throw conflict("This email already has an account", "EMAIL_TAKEN");
    const userId = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          role: "FACILITY_ADMIN",
          email: input.email,
          passwordHash: await hashPassword(input.tempPassword),
        })
        .returning({ id: users.id });
      await tx.insert(facilityAdmins).values({ userId: u!.id, facilityId: f.id });
      return u!.id;
    });
    await audit(req, "facility.admin_create", "user", userId);
    res.status(201).json({ userId });
  }),
);
