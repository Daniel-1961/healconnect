// Seed data for mock organizations (docs/organizations-plan.md).
// Imported by seed.ts during a full db:seed, and also runnable standalone via:
//   pnpm --filter @healconnect/api db:seed:orgs
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { db } from "./index";
import * as s from "./schema";

export interface SeedOrgsContext {
  adminId: string;
  proIds: string[];
  proUserIds: string[];
  clientIds: string[];
  passwordHash: string;
}

interface MockOrgDef {
  slug: string;
  name: string;
  description: string;
  languages: string[];
  phone: string;
  email: string;
  ownerIndex: number;
  memberIndices: number[];
  status: "APPROVED" | "PENDING_REVIEW" | "NEEDS_INFO";
  isLive: boolean;
  rejectionReason?: string;
  fees?: { sessionType: "VIDEO" | "VOICE" | "CHAT" | "PHONE"; durationMinutes: number; priceEtb: number }[];
  shifts?: { weekdays: number[]; startTime: string; endTime: string }[];
  reviews?: { clientIndex: number; rating: number; text: string; tags: string[]; reply?: string }[];
  manager?: { email: string; name: string };
}

const MOCK_ORGS: MockOrgDef[] = [
  {
    slug: "selam-mind-collective",
    name: "Selam Mind Collective",
    description:
      "A licensed multidisciplinary group practice in Addis Ababa bringing together psychiatrists, clinical psychologists, and counselors for anxiety, depression, trauma, and couples support.",
    languages: ["am", "en"],
    phone: "+251116670101",
    email: "care@selammind.et",
    ownerIndex: 0,
    memberIndices: [0, 2, 4, 14],
    status: "APPROVED",
    isLive: true,
    manager: { email: "orgmanager1@healconnect.et", name: "Meron Bekele" },
    fees: [
      { sessionType: "VIDEO", durationMinutes: 50, priceEtb: 1100 },
      { sessionType: "VIDEO", durationMinutes: 30, priceEtb: 700 },
      { sessionType: "VOICE", durationMinutes: 50, priceEtb: 950 },
      { sessionType: "VOICE", durationMinutes: 30, priceEtb: 600 },
      { sessionType: "CHAT", durationMinutes: 50, priceEtb: 800 },
      { sessionType: "CHAT", durationMinutes: 30, priceEtb: 500 },
      { sessionType: "PHONE", durationMinutes: 50, priceEtb: 950 },
    ],
    shifts: [
      { weekdays: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "13:00" },
      { weekdays: [1, 2, 3, 4, 5], startTime: "14:00", endTime: "18:00" },
      { weekdays: [6], startTime: "09:00", endTime: "13:00" },
    ],
    reviews: [
      {
        clientIndex: 0,
        rating: 5,
        text: "Booking was straightforward and the psychologist assigned to me was warm, attentive, and respectful.",
        tags: ["good_listener", "made_me_feel_safe"],
        reply: "Thank you for trusting Selam Mind Collective with your care.",
      },
      {
        clientIndex: 1,
        rating: 5,
        text: "Very punctual video session and clear guidance on practical next steps.",
        tags: ["on_time", "explains_clearly"],
      },
    ],
  },
  {
    slug: "oromia-holistic-care",
    name: "Oromia Holistic Care",
    description:
      "Multilingual mental health group practice offering culturally grounded counseling, psychiatric consultation, and family therapy in Afaan Oromo, Amharic, and English.",
    languages: ["om", "am", "en"],
    phone: "+251221110202",
    email: "hello@oromiaholistic.et",
    ownerIndex: 5,
    memberIndices: [5, 6, 11, 15],
    status: "APPROVED",
    isLive: true,
    fees: [
      { sessionType: "VIDEO", durationMinutes: 50, priceEtb: 900 },
      { sessionType: "VIDEO", durationMinutes: 30, priceEtb: 600 },
      { sessionType: "VOICE", durationMinutes: 50, priceEtb: 750 },
      { sessionType: "VOICE", durationMinutes: 30, priceEtb: 500 },
      { sessionType: "PHONE", durationMinutes: 50, priceEtb: 750 },
      { sessionType: "PHONE", durationMinutes: 30, priceEtb: 500 },
    ],
    shifts: [
      { weekdays: [1, 2, 3, 4, 5], startTime: "08:30", endTime: "12:30" },
      { weekdays: [1, 2, 3, 4, 5], startTime: "14:00", endTime: "17:30" },
    ],
    reviews: [
      {
        clientIndex: 2,
        rating: 5,
        text: "Being able to speak comfortably in Afaan Oromo made all the difference during a difficult week.",
        tags: ["good_listener", "made_me_feel_safe"],
        reply: "We are glad you felt supported in your preferred language.",
      },
    ],
  },
  {
    slug: "addis-horizon-therapy-group",
    name: "Addis Horizon Therapy Group",
    description:
      "Senior psychiatrists and therapists collaborating on mood care, addiction recovery, sleep health, and structured evidence-based psychotherapy across Ethiopia.",
    languages: ["am", "om", "en"],
    phone: "+251115540303",
    email: "intake@addishorizon.et",
    ownerIndex: 1,
    memberIndices: [1, 9, 19],
    status: "APPROVED",
    isLive: true,
    fees: [
      { sessionType: "VIDEO", durationMinutes: 50, priceEtb: 1400 },
      { sessionType: "VIDEO", durationMinutes: 30, priceEtb: 900 },
      { sessionType: "VOICE", durationMinutes: 50, priceEtb: 1200 },
      { sessionType: "CHAT", durationMinutes: 50, priceEtb: 1000 },
    ],
    shifts: [
      { weekdays: [1, 2, 3, 4, 5, 6], startTime: "09:00", endTime: "13:00" },
      { weekdays: [1, 2, 3, 4, 5], startTime: "15:00", endTime: "19:00" },
    ],
    reviews: [
      {
        clientIndex: 3,
        rating: 5,
        text: "Thoughtful clinical assessment and clear follow-up plan.",
        tags: ["explains_clearly", "on_time"],
      },
    ],
  },
  {
    slug: "birhan-youth-and-family-practice",
    name: "Birhan Youth & Family Practice",
    description:
      "Dedicated online therapy collective supporting young adults, parents, and students dealing with academic stress, grief, OCD, and major life transitions.",
    languages: ["am", "en"],
    phone: "+251118720404",
    email: "support@birhanyouth.et",
    ownerIndex: 17,
    memberIndices: [17, 8, 21],
    status: "APPROVED",
    isLive: true,
    fees: [
      { sessionType: "VIDEO", durationMinutes: 50, priceEtb: 850 },
      { sessionType: "VIDEO", durationMinutes: 30, priceEtb: 550 },
      { sessionType: "CHAT", durationMinutes: 50, priceEtb: 600 },
      { sessionType: "CHAT", durationMinutes: 30, priceEtb: 400 },
    ],
    shifts: [
      { weekdays: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "12:30" },
      { weekdays: [2, 4, 6], startTime: "14:00", endTime: "18:00" },
    ],
    reviews: [
      {
        clientIndex: 4,
        rating: 5,
        text: "Gentle, practical sessions that helped our family build calmer routines.",
        tags: ["good_listener", "made_me_feel_safe"],
      },
    ],
  },
  // Non-approved mock organizations: should remain hidden from public pages and only appear in admin workflows.
  {
    slug: "nile-serenity-practice",
    name: "Nile Serenity Practice",
    description:
      "Group counseling and trauma-informed psychotherapy collective awaiting platform verification before opening to public bookings.",
    languages: ["am", "en"],
    phone: "+251582200505",
    email: "verify@nileserenity.et",
    ownerIndex: 12,
    memberIndices: [12],
    status: "PENDING_REVIEW",
    isLive: false,
  },
  {
    slug: "tigray-hope-counseling-network",
    name: "Tigray Hope Counseling Network",
    description:
      "Community-based trauma, grief, and family resilience group practice currently updating registration records for review.",
    languages: ["ti", "am", "en"],
    phone: "+251344400606",
    email: "info@tigrayhope.et",
    ownerIndex: 13,
    memberIndices: [13],
    status: "NEEDS_INFO",
    isLive: false,
    rejectionReason: "Please upload an updated copy of your group practice registration certificate.",
  },
];

export async function seedOrganizations(ctx: SeedOrgsContext) {
  const { adminId, proIds, proUserIds, clientIds, passwordHash } = ctx;
  if (proIds.length < 22 || clientIds.length < 5) {
    throw new Error("seedOrganizations requires seeded professionals and clients");
  }

  // Subscription plans (insert only if none exist so standalone re-runs stay idempotent)
  let plans = await db.select().from(s.subscriptionPlans);
  if (plans.length === 0) {
    plans = await db
      .insert(s.subscriptionPlans)
      .values([
        { name: "Starter Group", monthlyPriceEtb: 2500, memberLimit: 5, isActive: true },
        { name: "Established Practice", monthlyPriceEtb: 5000, memberLimit: 15, isActive: true },
        { name: "Community Network", monthlyPriceEtb: 9000, memberLimit: null, isActive: true },
      ])
      .returning();
  }
  const defaultPlan = plans[1] ?? plans[0]!;
  const now = new Date();
  const dayMs = 86_400_000;
  let seededCount = 0;

  for (const [idx, def] of MOCK_ORGS.entries()) {
    const [existing] = await db
      .select({ id: s.organizations.id })
      .from(s.organizations)
      .where(eq(s.organizations.slug, def.slug));
    if (existing) continue;

    const ownerProId = proIds[def.ownerIndex];
    const ownerUserId = proUserIds[def.ownerIndex];
    if (!ownerProId || !ownerUserId) continue;

    const approvedAt = def.status === "APPROVED" ? new Date(now.getTime() - (12 - idx) * dayMs) : null;
    const liveAt = def.isLive ? new Date(now.getTime() - (10 - idx) * dayMs) : null;
    const paidUntil = def.isLive ? new Date(now.getTime() + 28 * dayMs) : null;
    const avgRating =
      def.reviews && def.reviews.length > 0
        ? Math.round((def.reviews.reduce((sum, r) => sum + r.rating, 0) / def.reviews.length) * 10) / 10
        : 0;

    const [org] = await db
      .insert(s.organizations)
      .values({
        slug: def.slug,
        name: def.name,
        description: def.description,
        languages: def.languages,
        phone: def.phone,
        email: def.email,
        ownerProfessionalId: ownerProId,
        status: def.status,
        rejectionReason: def.rejectionReason ?? null,
        submittedAt: new Date(now.getTime() - (14 - idx) * dayMs),
        approvedAt,
        isLive: def.isLive,
        liveAt,
        planId: def.status === "APPROVED" ? defaultPlan.id : null,
        paidUntil,
        ratingAvg: avgRating,
        ratingCount: def.reviews?.length ?? 0,
      })
      .returning();

    seededCount++;

    await db.insert(s.organizationStaff).values({
      organizationId: org!.id,
      userId: ownerUserId,
      role: "OWNER",
    });

    if (def.manager) {
      const [existingMgr] = await db.select().from(s.users).where(eq(s.users.email, def.manager.email));
      const mgrUser =
        existingMgr ??
        (
          await db
            .insert(s.users)
            .values({
              role: "ORG_MANAGER",
              email: def.manager.email,
              passwordHash,
              language: "en",
            })
            .returning()
        )[0]!;
      await db.insert(s.organizationStaff).values({
        organizationId: org!.id,
        userId: mgrUser.id,
        role: "MANAGER",
        name: def.manager.name,
      });
    }

    await db.insert(s.organizationMembers).values(
      def.memberIndices.map((mIdx) => ({
        organizationId: org!.id,
        professionalId: proIds[mIdx]!,
        status: "ACTIVE" as const,
        invitedByUserId: ownerUserId,
        respondedAt: new Date(now.getTime() - 10 * dayMs),
      })),
    );

    if (def.shifts?.length) {
      const shiftRows: (typeof s.organizationShifts.$inferInsert)[] = [];
      for (const mIdx of def.memberIndices) {
        for (const sh of def.shifts) {
          for (const weekday of sh.weekdays) {
            shiftRows.push({
              organizationId: org!.id,
              professionalId: proIds[mIdx]!,
              weekday,
              startTime: sh.startTime,
              endTime: sh.endTime,
            });
          }
        }
      }
      await db.insert(s.organizationShifts).values(shiftRows);
    }

    if (def.fees?.length) {
      await db.insert(s.organizationFees).values(def.fees.map((f) => ({ ...f, organizationId: org!.id })));
    }

    await db.insert(s.organizationVerificationRecords).values({
      organizationId: org!.id,
      actorUserId: ownerUserId,
      decision: "SUBMITTED",
    });
    if (def.status === "APPROVED") {
      await db.insert(s.organizationVerificationRecords).values({
        organizationId: org!.id,
        actorUserId: adminId,
        decision: "APPROVED",
      });
      await db.insert(s.subscriptionInvoices).values({
        organizationId: org!.id,
        planName: defaultPlan.name,
        amountEtb: defaultPlan.monthlyPriceEtb,
        status: "PAID",
        isFirst: true,
        periodStart: liveAt ?? now,
        periodEnd: paidUntil,
        dueAt: liveAt ?? now,
        paidAt: liveAt ?? now,
        paidVia: "ADMIN",
        actorUserId: adminId,
        note: "Seeded initial month",
      });
    } else if (def.status === "NEEDS_INFO") {
      await db.insert(s.organizationVerificationRecords).values({
        organizationId: org!.id,
        actorUserId: adminId,
        decision: "NEEDS_INFO",
        reason: def.rejectionReason ?? null,
      });
    }

    if (def.reviews?.length) {
      for (const [rIdx, rev] of def.reviews.entries()) {
        const startsAt = new Date(now.getTime() - (rIdx + 3) * dayMs);
        startsAt.setUTCHours(8, 0, 0, 0);
        const endsAt = new Date(startsAt.getTime() + 50 * 60_000);
        const memberProId = proIds[def.memberIndices[rIdx % def.memberIndices.length]!]!;
        const price = def.fees?.[0]?.priceEtb ?? 900;

        const [booking] = await db
          .insert(s.bookings)
          .values({
            clientId: clientIds[rev.clientIndex]!,
            professionalId: memberProId,
            organizationId: org!.id,
            assignmentStatus: "CONFIRMED",
            sessionType: "VIDEO",
            durationMinutes: 50,
            startsAt,
            endsAt,
            status: "COMPLETED",
            price,
            currency: "ETB",
            confirmedAt: new Date(startsAt.getTime() - dayMs),
            completedAt: endsAt,
          })
          .returning();

        const [session] = await db
          .insert(s.sessions)
          .values({
            bookingId: booking!.id,
            roomName: `hc-org-${booking!.id}`,
            status: "ENDED",
            startedAt: startsAt,
            endedAt: endsAt,
          })
          .returning();

        await db.insert(s.earningEntries).values({
          organizationId: org!.id,
          bookingId: booking!.id,
          type: "SESSION_EARNING",
          amount: Math.round(price * 0.85),
          currency: "ETB",
          description: "Organization session earning",
        });

        await db.insert(s.reviews).values({
          sessionId: session!.id,
          clientId: clientIds[rev.clientIndex]!,
          professionalId: memberProId,
          organizationId: org!.id,
          rating: rev.rating,
          text: rev.text,
          tags: rev.tags,
          status: "APPROVED",
          reply: rev.reply ?? null,
          repliedAt: rev.reply ? new Date(endsAt.getTime() + 6 * 3600_000) : null,
          moderatedById: adminId,
          moderatedAt: endsAt,
        });
      }
    }
  }

  console.warn(
    `Seeded ${seededCount} organizations (${MOCK_ORGS.filter((o) => o.isLive).length} approved & live).`,
  );
}

export async function seedOrganizationsStandalone() {
  if (process.env.NODE_ENV === "production") throw new Error("Do not seed production");
  const [admin] = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(sql`${s.users.role} IN ('SUPER_ADMIN', 'ADMIN')`)
    .limit(1);
  if (!admin) throw new Error("No admin user found. Run full db:seed first.");

  const proRows = await db
    .select({ id: s.professionals.id, userId: s.professionals.userId })
    .from(s.professionals)
    .orderBy(s.professionals.createdAt);
  const clientRows = await db.select({ id: s.clients.id }).from(s.clients).orderBy(s.clients.createdAt);

  const passwordHash = await bcrypt.hash("Passw0rd!", 10);
  await seedOrganizations({
    adminId: admin.id,
    proIds: proRows.map((p) => p.id),
    proUserIds: proRows.map((p) => p.userId),
    clientIds: clientRows.map((c) => c.id),
    passwordHash,
  });
}
