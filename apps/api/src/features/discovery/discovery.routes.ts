// Public discovery API (FR-01 to FR-05, FR-25). No login needed.
import {
  type SlotDayDto,
  formatEthiopian,
  professionalSearchSchema,
  slotsQuerySchema,
} from "@healconnect/shared";
import { and, isNull, asc, eq } from "drizzle-orm";
import { Router } from "express";
import { config } from "../../config";
import { db } from "../../db";
import { appSettings, crisisLines, documents, professionals } from "../../db/schema";
import { getStorage } from "../../providers/storage";
import { notFound } from "../../lib/errors";
import { localeOf } from "../../lib/locale";
import { ah, parse } from "../../lib/validate";
import { loadScheduleData } from "../scheduling/schedule-data";
import { addDays, generateSlots } from "../scheduling/slots";
import { getProfessionalProfile, listSpecializations, searchProfessionals } from "./discovery.service";

export const discoveryRouter = Router();

discoveryRouter.get(
  "/professionals",
  ah(async (req, res) => {
    const filters = parse(professionalSearchSchema, req.query);
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json(await searchProfessionals(filters, localeOf(req)));
  }),
);

discoveryRouter.get(
  "/professionals/:idOrSlug",
  ah(async (req, res) => {
    const profile = await getProfessionalProfile(req.params.idOrSlug!, localeOf(req));
    if (!profile) throw notFound("We could not find this professional", "PROFESSIONAL_NOT_FOUND");
    res.json(profile);
  }),
);

/** Free time slots for the booking screen, with Ethiopian dates (FR-13, SRS 6). */
discoveryRouter.get(
  "/professionals/:id/slots",
  ah(async (req, res) => {
    const q = parse(slotsQuerySchema, req.query);
    const [p] = await db
      .select({ id: professionals.id, status: professionals.status, isActive: professionals.isActive })
      .from(professionals)
      .where(eq(professionals.id, req.params.id!));
    if (!p || p.status !== "APPROVED" || !p.isActive)
      throw notFound("We could not find this professional", "PROFESSIONAL_NOT_FOUND");
    const to = addDays(q.from, q.days - 1);
    const data = (await loadScheduleData([p.id], q.from, to, { facilityId: q.facilityId })).get(p.id)!;
    const locale = localeOf(req);
    const days: SlotDayDto[] = generateSlots({
      ...data,
      durationMinutes: q.durationMinutes,
      minNoticeMinutes: config.BOOKING_MIN_NOTICE_MINUTES,
      fromDate: q.from,
      days: q.days,
    }).map((d) => ({
      date: d.date,
      ethiopianDate: formatEthiopian(new Date(`${d.date}T12:00:00+03:00`), locale),
      slots: d.slots.map((s) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() })),
    }));
    res.json({ timezone: "Africa/Addis_Ababa", days });
  }),
);

discoveryRouter.get(
  "/specializations",
  ah(async (req, res) => {
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json(await listSpecializations(localeOf(req)));
  }),
);

/** Crisis lines (FR-25). Admin-editable. Always public. */
discoveryRouter.get(
  "/crisis-lines",
  ah(async (_req, res) => {
    const lines = await db
      .select()
      .from(crisisLines)
      .where(eq(crisisLines.isActive, true))
      .orderBy(asc(crisisLines.sortOrder));
    const [cc] = await db.select().from(appSettings).where(eq(appSettings.key, "call_center_number"));
    res.json({
      lines: lines.map((l) => ({
        id: l.id,
        name: l.name,
        phone: l.phone,
        description: l.description,
        available: l.available,
      })),
      callCenter: (cc?.value as string | undefined) ?? null,
    });
  }),
);

discoveryRouter.get(
  "/public-settings",
  ah(async (_req, res) => {
    const rows = await db.select().from(appSettings);
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    res.setHeader("Cache-Control", "public, max-age=300");
    res.json({
      callCenterNumber: get("call_center_number") ?? null,
      cancellationPolicy: get("cancellation_policy") ?? null,
    });
  }),
);

/** Public profile photo of an approved professional (stored encrypted, served decrypted with caching). */
discoveryRouter.get(
  "/photos/:professionalId",
  ah(async (req, res) => {
    const [row] = await db
      .select({ key: documents.storageKey, mime: documents.mimeType, status: professionals.status })
      .from(documents)
      .innerJoin(professionals, eq(professionals.id, documents.ownerProfessionalId))
      .where(
        and(
          eq(documents.ownerProfessionalId, req.params.professionalId!),
          eq(documents.kind, "PHOTO"),
          isNull(documents.deletedAt),
        ),
      )
      .limit(1);
    if (!row || row.status !== "APPROVED") throw notFound();
    if (!(await getStorage().exists(row.key)))
      throw notFound("This photo is no longer available", "FILE_GONE");
    res.setHeader("Content-Type", row.mime);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.send(await getStorage().get(row.key));
  }),
);
