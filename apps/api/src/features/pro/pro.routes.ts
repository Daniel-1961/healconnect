// /pro routes: onboarding wizard, documents, submit, dashboard, availability, time off (FR-10, FR-11, FR-21).
import { hoursOverlap, onboardingSchema, timeOffSchema, weeklyHourSchema } from "@healconnect/shared";
import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  availability,
  bookings,
  clients,
  documents,
  earningEntries,
  organizations,
  professionals,
  reviews,
  timeOff,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { professionalIdOf, requireProfessional } from "../../middleware/auth";
import { getStorage, signedFileUrl } from "../../providers/storage";
import { storeUpload, uploadSingle } from "../documents/upload";
import { addisDateOf } from "../scheduling/slots";
import { completeness, loadPro, saveOnboarding, submitForReview } from "./pro.service";
import { visibleToMember } from "../organizations/org-booking.service";

export const proRouter = Router();
proRouter.use("/pro", requireProfessional);

proRouter.get(
  "/pro/me",
  ah(async (req, res) => {
    const p = await loadPro(professionalIdOf(req));
    res.json({
      id: p.id,
      slug: p.slug,
      status: p.status,
      rejectionReason: p.rejectionReason,
      pendingChanges: p.pendingChanges,
      onboardingStep: p.onboardingStep,
      personal: {
        fullName: p.fullName,
        title: p.title,
        gender: p.gender,
        city: p.city,
        phone: p.personalPhone,
      },
      email: p.user.email,
      professionalType: p.type,
      qualifications: p.qualifications.map((q) => ({
        degree: q.degree,
        institution: q.institution,
        year: q.year,
      })),
      license: p.licenses[0]
        ? {
            number: p.licenses[0].number,
            issuedBy: p.licenses[0].issuedBy,
            expiresAt: p.licenses[0].expiresAt ?? undefined,
          }
        : null,
      specializations: p.specializations.map((s) => s.specialization.slug),
      languages: p.languages.map((l) => l.languageCode),
      yearsExperience: p.yearsExperience,
      bio: p.bio,
      photoUrl: p.photoUrl,
      fees: p.fees.map((f) => ({
        sessionType: f.sessionType,
        durationMinutes: f.durationMinutes,
        priceEtb: f.priceEtb,
        priceUsd: f.priceUsd,
      })),
      sessionTypes: p.sessionTypes,
      weeklyHours: p.availability.map((a) => ({
        weekday: a.weekday,
        startTime: a.startTime,
        endTime: a.endTime,
      })),
      freeFollowUpDays: p.freeFollowUpDays,
      allowContactUnlock: p.allowContactUnlock,
      acceptsAbroad: p.acceptsAbroad,
      instantBooking: p.instantBooking,
      clinicAddress: p.clinicAddress,
      clinicPhone: p.clinicPhone,
      documents: p.documents,
      completeness: completeness(p),
      twoFactorEnabled: p.user.twoFactorEnabled,
    });
  }),
);

/** Save one section of the wizard ("save and continue later"). */
proRouter.put(
  "/pro/onboarding",
  ah(async (req, res) => {
    const body = parse(
      z.object({ step: z.number().int().min(0).max(20).optional(), data: onboardingSchema }),
      req.body,
    );
    const result = await saveOnboarding(professionalIdOf(req), body.data, body.step, req.user!.id);
    if (result.needsReview)
      await audit(req, "professional.change_requested", "professional", professionalIdOf(req));
    res.json(result);
  }),
);

/** License, ID, degree or profile photo. */
proRouter.post(
  "/pro/documents",
  uploadSingle,
  ah(async (req, res) => {
    const kind = parse(z.enum(["LICENSE", "ID_CARD", "DEGREE", "PHOTO"]), req.body.kind);
    const professionalId = professionalIdOf(req);
    const stored = await storeUpload(
      req.file,
      `pro/${professionalId}`,
      kind === "PHOTO" ? ["image/jpeg", "image/png", "image/webp"] : undefined,
    );
    // One current file per kind (except degrees)
    if (kind !== "DEGREE") {
      const old = await db
        .select()
        .from(documents)
        .where(and(eq(documents.ownerProfessionalId, professionalId), eq(documents.kind, kind)));
      for (const d of old)
        await getStorage()
          .delete(d.storageKey)
          .catch(() => undefined);
      if (old.length)
        await db.delete(documents).where(
          inArray(
            documents.id,
            old.map((d) => d.id),
          ),
        );
    }
    const [doc] = await db
      .insert(documents)
      .values({ ownerProfessionalId: professionalId, kind, scanStatus: "CLEAN", ...stored })
      .returning();
    if (kind === "PHOTO") {
      // Photos are public once approved; served through /photos/:professionalId
      await db
        .update(professionals)
        .set({ photoUrl: `/photos/${professionalId}?v=${doc!.id.slice(0, 8)}` })
        .where(eq(professionals.id, professionalId));
    }
    const [p] = await db
      .select({ status: professionals.status })
      .from(professionals)
      .where(eq(professionals.id, professionalId));
    if (kind === "LICENSE" && p?.status === "APPROVED")
      await audit(req, "professional.license_document_changed", "professional", professionalId);
    res.status(201).json({ id: doc!.id, kind, fileName: doc!.fileName });
  }),
);

proRouter.get(
  "/pro/documents/:id/url",
  ah(async (req, res) => {
    const [d] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, req.params.id!), eq(documents.ownerProfessionalId, professionalIdOf(req))));
    if (!d) throw notFound();
    res.json({ url: signedFileUrl(d.storageKey, d.fileName, d.mimeType) });
  }),
);

/**
 * Remove an uploaded file (PRO-17). Degrees and the photo can always go. The license and ID can be removed
 * only before approval: a live profile replaces them by uploading a new file, so it is never without one.
 */
proRouter.delete(
  "/pro/documents/:id",
  ah(async (req, res) => {
    const professionalId = professionalIdOf(req);
    const [d] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, req.params.id!), eq(documents.ownerProfessionalId, professionalId)));
    if (!d) throw notFound();
    const [p] = await db
      .select({ status: professionals.status })
      .from(professionals)
      .where(eq(professionals.id, professionalId));
    const reviewed = p?.status === "APPROVED" || p?.status === "SUSPENDED" || p?.status === "PENDING_REVIEW";
    if (reviewed && (d.kind === "LICENSE" || d.kind === "ID_CARD"))
      throw conflict("Upload a new file to replace this one", "DOCUMENT_REQUIRED");
    await db.delete(documents).where(eq(documents.id, d.id));
    await getStorage()
      .delete(d.storageKey)
      .catch(() => undefined);
    if (d.kind === "PHOTO")
      await db.update(professionals).set({ photoUrl: null }).where(eq(professionals.id, professionalId));
    await audit(req, "professional.document_removed", "professional", professionalId, { kind: d.kind });
    res.status(204).end();
  }),
);

proRouter.post(
  "/pro/submit",
  ah(async (req, res) => {
    await submitForReview(professionalIdOf(req), req.user!.id);
    await audit(req, "professional.submitted", "professional", professionalIdOf(req));
    res.json({ status: "PENDING_REVIEW" });
  }),
);

// ---------- Dashboard ----------
proRouter.get(
  "/pro/dashboard",
  ah(async (req, res) => {
    const professionalId = professionalIdOf(req);
    const now = new Date();
    const today = addisDateOf(now);
    const dayStart = new Date(`${today}T00:00:00+03:00`);
    const dayEnd = new Date(dayStart.getTime() + 86400_000);
    const monthStart = new Date(`${today.slice(0, 8)}01T00:00:00+03:00`);
    const active = ["CONFIRMED", "PENDING_ACCEPT"] as const;

    const bookingCols = {
      id: bookings.id,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      sessionType: bookings.sessionType,
      status: bookings.status,
      durationMinutes: bookings.durationMinutes,
      clientNickname: clients.nickname,
      clientFullName: clients.fullName,
      shareRealName: bookings.shareRealName,
      acceptDeadline: bookings.acceptDeadline,
      organizationName: organizations.name,
    };
    const [todays, upcoming, earnings, latest, p, balanceRows] = await Promise.all([
      db
        .select(bookingCols)
        .from(bookings)
        .innerJoin(clients, eq(clients.id, bookings.clientId))
        .leftJoin(organizations, eq(organizations.id, bookings.organizationId))
        .where(
          and(
            eq(bookings.professionalId, professionalId),
            visibleToMember,
            inArray(bookings.status, [...active]),
            gte(bookings.startsAt, dayStart),
            lt(bookings.startsAt, dayEnd),
          ),
        )
        .orderBy(asc(bookings.startsAt)),
      db
        .select(bookingCols)
        .from(bookings)
        .innerJoin(clients, eq(clients.id, bookings.clientId))
        .leftJoin(organizations, eq(organizations.id, bookings.organizationId))
        .where(
          and(
            eq(bookings.professionalId, professionalId),
            visibleToMember,
            inArray(bookings.status, [...active]),
            gte(bookings.startsAt, dayEnd),
          ),
        )
        .orderBy(asc(bookings.startsAt))
        .limit(10),
      db
        .select({
          currency: earningEntries.currency,
          total: sql<number>`coalesce(sum(${earningEntries.amount}),0)::int`,
        })
        .from(earningEntries)
        .where(
          and(
            eq(earningEntries.professionalId, professionalId),
            eq(earningEntries.type, "SESSION_EARNING"),
            gte(earningEntries.createdAt, monthStart),
          ),
        )
        .groupBy(earningEntries.currency),
      db
        .select({
          id: reviews.id,
          rating: reviews.rating,
          text: reviews.text,
          createdAt: reviews.createdAt,
          reply: reviews.reply,
        })
        .from(reviews)
        .where(
          and(
            eq(reviews.professionalId, professionalId),
            eq(reviews.status, "APPROVED"),
            isNull(reviews.organizationId),
          ),
        )
        .orderBy(desc(reviews.createdAt))
        .limit(3),
      loadPro(professionalId),
      db
        .select({
          currency: earningEntries.currency,
          total: sql<number>`coalesce(sum(${earningEntries.amount}),0)::int`,
        })
        .from(earningEntries)
        .where(eq(earningEntries.professionalId, professionalId))
        .groupBy(earningEntries.currency),
    ]);
    // Anonymity (FR-16): real name only when the client chose to share it for this booking
    const shape = (b: (typeof todays)[number]) => ({
      id: b.id,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      sessionType: b.sessionType,
      status: b.status,
      durationMinutes: b.durationMinutes,
      acceptDeadline: b.acceptDeadline,
      clientName: b.shareRealName && b.clientFullName ? b.clientFullName : b.clientNickname,
      organization: b.organizationName ? { name: b.organizationName } : null,
    });
    const sum = (rows: { currency: string; total: number }[]) => ({
      ETB: rows.find((r) => r.currency === "ETB")?.total ?? 0,
      USD: rows.find((r) => r.currency === "USD")?.total ?? 0,
    });
    res.json({
      status: p.status,
      today: todays.map(shape),
      upcoming: upcoming.map(shape),
      earningsThisMonth: sum(earnings),
      balance: sum(balanceRows),
      latestReviews: latest,
      rating: { average: p.ratingAvg, count: p.ratingCount },
      completeness: completeness(p),
    });
  }),
);

// ---------- Availability and time off (FR-13) ----------
proRouter.put(
  "/pro/availability",
  ah(async (req, res) => {
    const { weeklyHours } = parse(z.object({ weeklyHours: z.array(weeklyHourSchema).max(50) }), req.body);
    const professionalId = professionalIdOf(req);
    if (hoursOverlap(weeklyHours)) throw badRequest("Working hours overlap on the same day", "HOURS_OVERLAP");
    await db.transaction(async (tx) => {
      await tx.delete(availability).where(eq(availability.professionalId, professionalId));
      if (weeklyHours.length)
        await tx.insert(availability).values(weeklyHours.map((w) => ({ ...w, professionalId })));
    });
    res.json({ weeklyHours });
  }),
);

proRouter.get(
  "/pro/time-off",
  ah(async (req, res) => {
    res.json(
      await db
        .select()
        .from(timeOff)
        .where(
          and(
            eq(timeOff.professionalId, professionalIdOf(req)),
            gte(timeOff.endDate, addisDateOf(new Date())),
          ),
        )
        .orderBy(asc(timeOff.startDate)),
    );
  }),
);
proRouter.post(
  "/pro/time-off",
  ah(async (req, res) => {
    const input = parse(timeOffSchema, req.body);
    const [row] = await db
      .insert(timeOff)
      .values({ ...input, professionalId: professionalIdOf(req) })
      .returning();
    res.status(201).json(row);
  }),
);
proRouter.delete(
  "/pro/time-off/:id",
  ah(async (req, res) => {
    await db
      .delete(timeOff)
      .where(and(eq(timeOff.id, req.params.id!), eq(timeOff.professionalId, professionalIdOf(req))));
    res.status(204).end();
  }),
);

proRouter.put(
  "/pro/settings/booking-mode",
  ah(async (req, res) => {
    const { instantBooking } = parse(z.object({ instantBooking: z.boolean() }), req.body);
    await db
      .update(professionals)
      .set({ instantBooking })
      .where(eq(professionals.id, professionalIdOf(req)));
    res.json({ instantBooking });
  }),
);
