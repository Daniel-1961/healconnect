// Professional portal logic (FR-10, FR-11, FR-21).
import { hoursOverlap, type OnboardingInput } from "@healconnect/shared";
import { eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import {
  availability,
  consultationFees,
  documents,
  licenses,
  professionalLanguages,
  professionalSpecializations,
  professionals,
  qualifications,
  specializations,
  verificationRecords,
} from "../../db/schema";
import { badRequest, notFound } from "../../lib/errors";

export async function loadPro(professionalId: string) {
  const p = await db.query.professionals.findFirst({
    where: eq(professionals.id, professionalId),
    with: {
      specializations: { with: { specialization: true } },
      languages: true,
      fees: true,
      availability: true,
      qualifications: true,
      licenses: true,
      user: { columns: { email: true, phone: true, twoFactorEnabled: true } },
    },
  });
  if (!p) throw notFound();
  const docs = await db
    .select({
      id: documents.id,
      kind: documents.kind,
      fileName: documents.fileName,
      createdAt: documents.createdAt,
    })
    .from(documents)
    .where(eq(documents.ownerProfessionalId, professionalId));
  return { ...p, documents: docs };
}

export type FullPro = Awaited<ReturnType<typeof loadPro>>;

/** What is still missing before the application can be submitted. Photo is recommended, not required. */
export function completeness(p: FullPro): { percent: number; missing: string[] } {
  const checks: [string, boolean, boolean][] = [
    // [key, done, required]
    ["personal", !!(p.fullName && p.city && p.personalPhone), true],
    ["type", !!p.type && p.onboardingStep >= 2, true],
    ["education", p.qualifications.length > 0, true],
    ["license", p.licenses.length > 0 && p.documents.some((d) => d.kind === "LICENSE"), true],
    ["id", p.documents.some((d) => d.kind === "ID_CARD"), true],
    ["expertise", p.specializations.length > 0 && p.languages.length > 0, true],
    ["bio", (p.bio?.trim().length ?? 0) >= 50, true],
    ["fees", p.fees.length > 0, true],
    ["schedule", p.availability.length > 0, true],
    ["photo", !!p.photoUrl, false],
  ];
  const done = checks.filter(([, ok]) => ok).length;
  return {
    percent: Math.round((done / checks.length) * 100),
    missing: checks.filter(([, ok, req]) => !ok && req).map(([k]) => k),
  };
}

/** Recompute denormalized search fields after fee changes. */
export async function refreshPriceIndex(professionalId: string) {
  const fees = await db
    .select()
    .from(consultationFees)
    .where(eq(consultationFees.professionalId, professionalId));
  const types = [...new Set(fees.map((f) => f.sessionType))];
  await db
    .update(professionals)
    .set({
      fromPriceEtb: fees.length ? Math.min(...fees.map((f) => f.priceEtb)) : null,
      fromPriceUsd: fees.length ? Math.min(...fees.map((f) => f.priceUsd)) : null,
      sessionTypes: types,
    })
    .where(eq(professionals.id, professionalId));
}

/**
 * Save one or more onboarding sections. Draft profiles change directly.
 * For approved profiles, changes to professional type or license go to admin review (Prompt 6)
 * and the public profile keeps the old values until approved.
 */
export async function saveOnboarding(
  professionalId: string,
  input: OnboardingInput,
  step?: number,
  actorUserId?: string,
) {
  const [p] = await db.select().from(professionals).where(eq(professionals.id, professionalId));
  if (!p) throw notFound();
  const live = p.status === "APPROVED" || p.status === "SUSPENDED";
  const pending: Record<string, unknown> = {
    ...((p.pendingChanges as Record<string, unknown> | null) ?? {}),
  };
  let needsReview = false;

  await db.transaction(async (tx) => {
    const set: Partial<typeof professionals.$inferInsert> = {};
    if (input.personal) {
      if (input.personal.fullName) set.fullName = input.personal.fullName;
      if (input.personal.title !== undefined) set.title = input.personal.title || null;
      if (input.personal.gender) set.gender = input.personal.gender;
      if (input.personal.city) set.city = input.personal.city;
      if (input.personal.phone) set.personalPhone = input.personal.phone;
    }
    if (input.professionalType) {
      if (live && input.professionalType !== p.type) {
        pending.type = input.professionalType;
        needsReview = true;
      } else if (!live) set.type = input.professionalType;
    }
    if (input.yearsExperience !== undefined) set.yearsExperience = input.yearsExperience;
    if (input.bio !== undefined) set.bio = input.bio;
    if (input.freeFollowUpDays !== undefined) set.freeFollowUpDays = input.freeFollowUpDays;
    if (input.allowContactUnlock !== undefined) set.allowContactUnlock = input.allowContactUnlock;
    if (input.acceptsAbroad !== undefined) set.acceptsAbroad = input.acceptsAbroad;
    if (input.instantBooking !== undefined) set.instantBooking = input.instantBooking;
    if (input.clinicAddress !== undefined) set.clinicAddress = input.clinicAddress || null;
    if (input.clinicPhone !== undefined) set.clinicPhone = input.clinicPhone || null;
    if (step !== undefined && step > p.onboardingStep) set.onboardingStep = step;
    if (Object.keys(set).length)
      await tx.update(professionals).set(set).where(eq(professionals.id, professionalId));

    if (input.qualifications) {
      await tx.delete(qualifications).where(eq(qualifications.professionalId, professionalId));
      if (input.qualifications.length)
        await tx.insert(qualifications).values(input.qualifications.map((q) => ({ ...q, professionalId })));
    }
    if (input.license) {
      const [existing] = await tx.select().from(licenses).where(eq(licenses.professionalId, professionalId));
      // PRO-10: the expiry date counts too; a renewed licence goes to review like a new number
      const same =
        existing &&
        existing.number === input.license.number &&
        existing.issuedBy === input.license.issuedBy &&
        (existing.expiresAt ?? null) === (input.license.expiresAt || null);
      if (live && !same) {
        pending.license = input.license;
        needsReview = true;
      } else if (!live) {
        await tx.delete(licenses).where(eq(licenses.professionalId, professionalId));
        await tx.insert(licenses).values({
          professionalId,
          number: input.license.number,
          issuedBy: input.license.issuedBy,
          expiresAt: input.license.expiresAt || null,
        });
      }
    }
    if (input.specializations) {
      const rows = input.specializations.length
        ? await tx
            .select({ id: specializations.id })
            .from(specializations)
            .where(inArray(specializations.slug, input.specializations))
        : [];
      await tx
        .delete(professionalSpecializations)
        .where(eq(professionalSpecializations.professionalId, professionalId));
      if (rows.length)
        await tx
          .insert(professionalSpecializations)
          .values(rows.map((r) => ({ professionalId, specializationId: r.id })));
    }
    if (input.languages) {
      await tx.delete(professionalLanguages).where(eq(professionalLanguages.professionalId, professionalId));
      if (input.languages.length)
        await tx
          .insert(professionalLanguages)
          .values(input.languages.map((languageCode) => ({ professionalId, languageCode })));
    }
    if (input.fees) {
      const seen = new Set<string>();
      for (const f of input.fees) {
        const k = `${f.sessionType}-${f.durationMinutes}`;
        if (seen.has(k))
          throw badRequest("Each session type and duration can only have one price", "DUPLICATE_FEE");
        seen.add(k);
      }
      await tx.delete(consultationFees).where(eq(consultationFees.professionalId, professionalId));
      if (input.fees.length)
        await tx.insert(consultationFees).values(input.fees.map((f) => ({ ...f, professionalId })));
    }
    if (input.weeklyHours) {
      // Same rule as PUT /pro/availability: the profile's schedule step must not save overlapping blocks
      if (hoursOverlap(input.weeklyHours))
        throw badRequest("Working hours overlap on the same day", "HOURS_OVERLAP");
      await tx.delete(availability).where(eq(availability.professionalId, professionalId));
      if (input.weeklyHours.length)
        await tx.insert(availability).values(input.weeklyHours.map((w) => ({ ...w, professionalId })));
    }
    if (needsReview) {
      delete pending.infoRequest; // the professional has answered the admin's question (ADM-05)
      await tx
        .update(professionals)
        .set({ pendingChanges: pending })
        .where(eq(professionals.id, professionalId));
      await tx.insert(verificationRecords).values({
        professionalId,
        actorUserId,
        decision: "SUBMITTED",
        reason: "Change to profession or license",
      });
    }
  });
  if (input.fees) await refreshPriceIndex(professionalId);
  return { needsReview };
}

export async function submitForReview(professionalId: string, actorUserId: string) {
  const p = await loadPro(professionalId);
  if (!["DRAFT", "NEEDS_INFO", "REJECTED"].includes(p.status))
    throw badRequest("Your application is already submitted", "ALREADY_SUBMITTED");
  const { missing } = completeness(p);
  if (missing.length)
    throw badRequest("Please complete every step before you submit", "INCOMPLETE", { missing });
  await db
    .update(professionals)
    .set({ status: "PENDING_REVIEW", submittedAt: new Date(), rejectionReason: null })
    .where(eq(professionals.id, professionalId));
  await db.insert(verificationRecords).values({ professionalId, actorUserId, decision: "SUBMITTED" });
}
