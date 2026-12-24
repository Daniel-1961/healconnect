// Professional discovery, search and filtering (FR-02, FR-03, FR-04). Only APPROVED and ACTIVE professionals.
import type {
  ProfessionalCardDto,
  ProfessionalProfileDto,
  ProfessionalSearch,
  ProfessionalType,
  SessionType,
} from "@healconnect/shared";
import { type SQL, and, asc, desc, eq, exists, gte, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { config } from "../../config";
import { db } from "../../db";
import {
  availability,
  consultationFees,
  consultationPackages,
  facilityProfessionals,
  partnerFacilities,
  professionalLanguages,
  professionalSpecializations,
  professionals,
  qualifications,
  reviews,
  specializations,
  sponsorProgramProfessionals,
  timeOff,
} from "../../db/schema";
import { loadScheduleData } from "../scheduling/schedule-data";
import { addDays, addisDateOf, nextAvailable, weekdayOf } from "../scheduling/slots";

const publicWhere = and(eq(professionals.status, "APPROVED"), eq(professionals.isActive, true));

type Locale = "en" | "am" | "om";
const specName = (locale: Locale) =>
  locale === "am"
    ? specializations.nameAm
    : locale === "om"
      ? specializations.nameOm
      : specializations.nameEn;

function buildFilters(f: ProfessionalSearch, now: Date): SQL[] {
  const where: SQL[] = [publicWhere!];
  if (f.q) {
    const like = `%${f.q.replace(/[%_]/g, "")}%`;
    where.push(
      or(
        ilike(professionals.fullName, like),
        ilike(professionals.bio, like),
        exists(
          db
            .select({ one: sql`1` })
            .from(professionalSpecializations)
            .innerJoin(specializations, eq(specializations.id, professionalSpecializations.specializationId))
            .where(
              and(
                eq(professionalSpecializations.professionalId, professionals.id),
                or(
                  ilike(specializations.nameEn, like),
                  ilike(specializations.nameAm, like),
                  ilike(specializations.nameOm, like),
                  ilike(specializations.slug, like),
                ),
              ),
            ),
        ),
      )!,
    );
  }
  if (f.type?.length) where.push(inArray(professionals.type, f.type));
  if (f.city) where.push(eq(professionals.city, f.city));
  if (f.gender) where.push(eq(professionals.gender, f.gender));
  if (f.acceptsAbroad) where.push(eq(professionals.acceptsAbroad, true));
  if (f.program)
    where.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(sponsorProgramProfessionals)
          .where(
            and(
              eq(sponsorProgramProfessionals.programId, f.program),
              eq(sponsorProgramProfessionals.professionalId, professionals.id),
            ),
          ),
      ),
    );
  if (f.minRating !== undefined) where.push(gte(professionals.ratingAvg, f.minRating));
  if (f.sessionType?.length)
    where.push(
      sql`${professionals.sessionTypes} && ARRAY[${sql.join(
        f.sessionType.map((s) => sql`${s}`),
        sql`, `,
      )}]::session_type[]`,
    );
  if (f.specialization) {
    const slugs = f.specialization.split(",").filter(Boolean);
    where.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(professionalSpecializations)
          .innerJoin(specializations, eq(specializations.id, professionalSpecializations.specializationId))
          .where(
            and(
              eq(professionalSpecializations.professionalId, professionals.id),
              inArray(specializations.slug, slugs),
            ),
          ),
      ),
    );
  }
  if (f.language) {
    const codes = f.language.split(",").filter(Boolean);
    where.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(professionalLanguages)
          .where(
            and(
              eq(professionalLanguages.professionalId, professionals.id),
              inArray(professionalLanguages.languageCode, codes),
            ),
          ),
      ),
    );
  }
  const priceCol = f.currency === "USD" ? professionals.fromPriceUsd : professionals.fromPriceEtb;
  if (f.minFee !== undefined) where.push(gte(priceCol, f.minFee));
  if (f.maxFee !== undefined) where.push(lte(priceCol, f.maxFee));
  if (f.availableToday) {
    // Works today, still has working time left (with 2h notice), and not on a day off. Exact slots checked after.
    const today = addisDateOf(now);
    const nowAddis = new Date(now.getTime() + (3 * 60 + 120) * 60_000).toISOString().slice(11, 16);
    where.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(availability)
          .where(
            and(
              eq(availability.professionalId, professionals.id),
              eq(availability.weekday, weekdayOf(today)),
              sql`${availability.endTime} > ${nowAddis}`,
            ),
          ),
      ),
    );
    where.push(
      sql`NOT EXISTS (SELECT 1 FROM ${timeOff} WHERE ${timeOff.professionalId} = ${professionals.id} AND ${today}::date BETWEEN ${timeOff.startDate} AND ${timeOff.endDate})`,
    );
  }
  return where;
}

/** Ranking used for "best match": Bayesian average rating, so 5.0 from 1 review does not beat 4.8 from 40. */
const bestScore = sql`((${professionals.ratingAvg} * ${professionals.ratingCount}) + 4.0 * 5) / (${professionals.ratingCount} + 5)`;

export async function searchProfessionals(f: ProfessionalSearch, locale: Locale, now = new Date()) {
  const where = and(...buildFilters(f, now));
  const priceCol = f.currency === "USD" ? professionals.fromPriceUsd : professionals.fromPriceEtb;
  const order =
    f.sort === "price_asc"
      ? [asc(priceCol), desc(bestScore)]
      : f.sort === "price_desc"
        ? [desc(priceCol), desc(bestScore)]
        : f.sort === "rating"
          ? [desc(professionals.ratingAvg), desc(professionals.ratingCount)]
          : [desc(bestScore), asc(professionals.fullName)];

  const [{ total }] = (await db
    .select({ total: sql<number>`count(*)::int` })
    .from(professionals)
    .where(where)) as [{ total: number }];

  let pageIds: string[];
  let nextMap = new Map<string, Date | null>();
  const needsAvailability = f.sort === "next_available" || f.availableToday;

  if (needsAvailability) {
    // Compute next free slot for all matches (bounded), then sort/filter in memory.
    const all = await db
      .select({ id: professionals.id })
      .from(professionals)
      .where(where)
      .orderBy(...order)
      .limit(500);
    nextMap = await computeNextAvailable(
      all.map((r) => r.id),
      now,
    );
    let ids = all.map((r) => r.id);
    if (f.availableToday) {
      const today = addisDateOf(now);
      ids = ids.filter((id) => {
        const n = nextMap.get(id);
        return n && addisDateOf(n) === today;
      });
    }
    if (f.sort === "next_available") {
      ids.sort((a, b) => (nextMap.get(a)?.getTime() ?? Infinity) - (nextMap.get(b)?.getTime() ?? Infinity));
    }
    const filteredTotal = ids.length;
    pageIds = ids.slice((f.page - 1) * f.pageSize, f.page * f.pageSize);
    const items = await loadCards(pageIds, locale, nextMap);
    return { items, total: f.availableToday ? filteredTotal : total, page: f.page, pageSize: f.pageSize };
  }

  const rows = await db
    .select({ id: professionals.id })
    .from(professionals)
    .where(where)
    .orderBy(...order)
    .limit(f.pageSize)
    .offset((f.page - 1) * f.pageSize);
  pageIds = rows.map((r) => r.id);
  nextMap = await computeNextAvailable(pageIds, now);
  const items = await loadCards(pageIds, locale, nextMap);
  return { items, total, page: f.page, pageSize: f.pageSize };
}

export async function computeNextAvailable(
  ids: string[],
  now: Date,
  durationMinutes = 50,
): Promise<Map<string, Date | null>> {
  const from = addisDateOf(now);
  const data = await loadScheduleData(ids, from, addDays(from, 14));
  const out = new Map<string, Date | null>();
  for (const id of ids) {
    const d = data.get(id)!;
    out.set(
      id,
      nextAvailable({
        ...d,
        durationMinutes,
        now,
        days: 14,
        minNoticeMinutes: config.BOOKING_MIN_NOTICE_MINUTES,
      }),
    );
  }
  return out;
}

/** Load card data for ids, keeping the given order. */
export async function loadCards(
  ids: string[],
  locale: Locale,
  nextMap: Map<string, Date | null>,
): Promise<ProfessionalCardDto[]> {
  if (ids.length === 0) return [];
  const [pros, specs, langs] = await Promise.all([
    db.select().from(professionals).where(inArray(professionals.id, ids)),
    db
      .select({
        professionalId: professionalSpecializations.professionalId,
        slug: specializations.slug,
        name: specName(locale),
        sortOrder: specializations.sortOrder,
      })
      .from(professionalSpecializations)
      .innerJoin(specializations, eq(specializations.id, professionalSpecializations.specializationId))
      .where(inArray(professionalSpecializations.professionalId, ids))
      .orderBy(asc(specializations.sortOrder)),
    db.select().from(professionalLanguages).where(inArray(professionalLanguages.professionalId, ids)),
  ]);
  const byId = new Map(pros.map((p) => [p.id, p]));
  return ids
    .map((id) => byId.get(id))
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) => ({
      id: p.id,
      slug: p.slug,
      fullName: p.fullName,
      title: p.title,
      type: p.type as ProfessionalType,
      photoUrl: p.photoUrl,
      gender: p.gender,
      city: p.city, // city only, never the full address (privacy)
      verified: p.status === "APPROVED",
      specializations: specs
        .filter((s) => s.professionalId === p.id)
        .map((s) => ({ slug: s.slug, name: s.name })),
      languages: langs.filter((l) => l.professionalId === p.id).map((l) => l.languageCode),
      sessionTypes: p.sessionTypes as SessionType[],
      yearsExperience: p.yearsExperience,
      rating: p.ratingAvg,
      reviewCount: p.ratingCount,
      fromPriceEtb: p.fromPriceEtb,
      fromPriceUsd: p.fromPriceUsd,
      nextAvailableAt: nextMap.get(p.id)?.toISOString() ?? null,
      acceptsAbroad: p.acceptsAbroad,
    }));
}

export async function getProfessionalProfile(
  idOrSlug: string,
  locale: Locale,
  now = new Date(),
): Promise<ProfessionalProfileDto | null> {
  const isUuid = /^[0-9a-f-]{36}$/i.test(idOrSlug);
  const [p] = await db
    .select()
    .from(professionals)
    .where(and(publicWhere, isUuid ? eq(professionals.id, idOrSlug) : eq(professionals.slug, idOrSlug)))
    .limit(1);
  if (!p) return null;
  const nextMap = await computeNextAvailable([p.id], now);
  const [card] = await loadCards([p.id], locale, nextMap);
  const [quals, fees, pkgs, facs, revs, tagRows] = await Promise.all([
    db.select().from(qualifications).where(eq(qualifications.professionalId, p.id)),
    db
      .select()
      .from(consultationFees)
      .where(eq(consultationFees.professionalId, p.id))
      .orderBy(asc(consultationFees.sessionType), desc(consultationFees.durationMinutes)),
    db
      .select()
      .from(consultationPackages)
      .where(and(eq(consultationPackages.professionalId, p.id), eq(consultationPackages.isActive, true))),
    db
      .select({
        id: partnerFacilities.id,
        slug: partnerFacilities.slug,
        name: partnerFacilities.name,
        city: partnerFacilities.city,
        isInternational: partnerFacilities.isInternational,
        offersVideoFollowUp: partnerFacilities.offersVideoFollowUp,
      })
      .from(facilityProfessionals)
      .innerJoin(partnerFacilities, eq(partnerFacilities.id, facilityProfessionals.facilityId))
      .where(and(eq(facilityProfessionals.professionalId, p.id), eq(partnerFacilities.isActive, true))),
    db.query.reviews.findMany({
      where: and(
        eq(reviews.professionalId, p.id),
        eq(reviews.status, "APPROVED"),
        isNull(reviews.organizationId),
      ),
      orderBy: desc(reviews.createdAt),
      limit: 5,
      with: { client: { columns: { nickname: true } } },
    }),
    db.execute<{ tag: string; n: number }>(
      sql`SELECT unnest(tags) AS tag, count(*)::int AS n FROM ${reviews} WHERE ${reviews.professionalId} = ${p.id} AND ${reviews.status} = 'APPROVED' AND ${reviews.organizationId} IS NULL GROUP BY 1`,
    ),
  ]);
  return {
    ...card!,
    bio: p.bio,
    qualifications: quals.map((q) => ({ degree: q.degree, institution: q.institution, year: q.year })),
    fees: fees.map((f) => ({
      id: f.id,
      sessionType: f.sessionType as SessionType,
      durationMinutes: f.durationMinutes,
      priceEtb: f.priceEtb,
      priceUsd: f.priceUsd,
    })),
    packages: pkgs.map((k) => ({
      id: k.id,
      name: k.name,
      sessionCount: k.sessionCount,
      sessionType: k.sessionType,
      durationMinutes: k.durationMinutes,
      priceEtb: k.priceEtb,
      priceUsd: k.priceUsd,
    })),
    freeFollowUpDays: p.freeFollowUpDays,
    instantBooking: p.instantBooking,
    allowContactUnlock: p.allowContactUnlock,
    facilities: facs,
    reviewSummary: {
      average: p.ratingAvg,
      count: p.ratingCount,
      tags: Object.fromEntries(tagRows.rows.map((r) => [r.tag, r.n])),
    },
    latestReviews: revs.map((r) => ({
      id: r.id,
      rating: r.rating,
      text: r.text,
      tags: r.tags,
      // Anonymous reviews show no name; others show the nickname only (never the real name)
      authorName: r.isAnonymous ? "" : r.client.nickname,
      createdAt: r.createdAt.toISOString(),
      reply: r.reply,
    })),
  } as ProfessionalProfileDto;
}

export async function listSpecializations(locale: Locale) {
  const rows = await db
    .select({
      id: specializations.id,
      slug: specializations.slug,
      name: specName(locale),
      icon: specializations.icon,
      count: sql<number>`(SELECT count(*)::int FROM ${professionalSpecializations} ps JOIN ${professionals} p ON p.id = ps.professional_id WHERE ps.specialization_id = ${specializations.id} AND p.status = 'APPROVED' AND p.is_active)`,
    })
    .from(specializations)
    .orderBy(asc(specializations.sortOrder));
  return rows;
}
