import type { BookingDto, BookingStatus, ProfessionalType } from "@healconnect/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../../db";
import {
  bookings,
  clients,
  familyMembers,
  organizations,
  paymentTransactions,
  professionals,
  reviews,
  sessions,
} from "../../db/schema";
import { decryptText } from "../../lib/crypto";
import { getCancellationPolicy } from "../../lib/settings";
import { contactFor } from "../payments/payment.service";
import { canReschedule, refundPercent } from "./policy";
import { followUpEligible } from "./booking.service";
import { visibleToMember } from "../organizations/org-booking.service";

type Viewer =
  { kind: "client"; clientId: string } | { kind: "professional"; professionalId: string } | { kind: "staff" };

/** Build booking DTOs. Anonymity (FR-16): professionals see the nickname unless the client shared the real name. */
export async function toBookingDtos(
  rows: (typeof bookings.$inferSelect)[],
  viewer: Viewer,
): Promise<BookingDto[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const policy = await getCancellationPolicy();
  const orgIds = [...new Set(rows.map((r) => r.organizationId).filter((x): x is string => !!x))];
  const [pros, cls, pays, sess, fams, orgs] = await Promise.all([
    db
      .select()
      .from(professionals)
      .where(inArray(professionals.id, [...new Set(rows.map((r) => r.professionalId))])),
    db
      .select()
      .from(clients)
      .where(inArray(clients.id, [...new Set(rows.map((r) => r.clientId))])),
    db
      .select()
      .from(paymentTransactions)
      .where(inArray(paymentTransactions.bookingId, ids))
      .orderBy(desc(paymentTransactions.createdAt)),
    db
      .select({ id: sessions.id, bookingId: sessions.bookingId })
      .from(sessions)
      .where(inArray(sessions.bookingId, ids)),
    db
      .select()
      .from(familyMembers)
      .where(
        inArray(
          familyMembers.id,
          rows.map((r) => r.familyMemberId).filter((x): x is string => !!x),
        ),
      ),
    orgIds.length
      ? db
          .select({ id: organizations.id, slug: organizations.slug, name: organizations.name })
          .from(organizations)
          .where(inArray(organizations.id, orgIds))
      : Promise.resolve([]),
  ]);
  // Sessions the client already rated: the "rate" button is hidden for them
  const sessIds = sess.map((x) => x.id);
  const rated = new Set(
    sessIds.length
      ? (
          await db
            .select({ sessionId: reviews.sessionId })
            .from(reviews)
            .where(inArray(reviews.sessionId, sessIds))
        ).map((r) => r.sessionId)
      : [],
  );
  // WEB-05: which completed session can still get a free follow-up, and until when (same rule as booking).
  const followUpUntil = new Map<string, string>();
  if (viewer.kind === "client") {
    const proIds = [...new Set(rows.filter((r) => r.status === "COMPLETED").map((r) => r.professionalId))];
    for (const pid of proIds) {
      const p = pros.find((x) => x.id === pid);
      if (!p || p.freeFollowUpDays <= 0) continue;
      const prev = await followUpEligible(viewer.clientId, pid, p.freeFollowUpDays);
      if (prev)
        followUpUntil.set(
          prev.id,
          new Date(prev.endsAt.getTime() + p.freeFollowUpDays * 86400_000).toISOString(),
        );
    }
  }
  const now = new Date();
  const out: BookingDto[] = [];
  for (const b of rows) {
    const p = pros.find((x) => x.id === b.professionalId)!;
    const c = cls.find((x) => x.id === b.clientId)!;
    const pay = pays.find((x) => x.bookingId === b.id) ?? null;
    const fam = fams.find((f) => f.id === b.familyMemberId);
    const showReal = viewer.kind !== "professional" || (b.shareRealName && !!c.fullName);
    const baseName = showReal && viewer.kind === "professional" ? c.fullName! : c.nickname;
    const active = ["CONFIRMED", "PENDING_ACCEPT"].includes(b.status);
    const org = b.organizationId ? (orgs.find((o) => o.id === b.organizationId) ?? null) : null;
    // Stage O5: until the organization confirms a member, the client is not told who it is
    const hideMember = !!org && viewer.kind === "client" && b.assignmentStatus !== "CONFIRMED";
    out.push({
      id: b.id,
      status: b.status as BookingStatus,
      sessionType: b.sessionType,
      durationMinutes: b.durationMinutes,
      startsAt: b.startsAt.toISOString(),
      endsAt: b.endsAt.toISOString(),
      holdExpiresAt: b.holdExpiresAt?.toISOString() ?? null,
      acceptDeadline: b.acceptDeadline?.toISOString() ?? null,
      price: b.price,
      currency: b.currency,
      isFollowUp: b.kind === "FOLLOW_UP",
      followUpUntil: viewer.kind === "client" ? (followUpUntil.get(b.id) ?? null) : undefined,
      professional: hideMember
        ? {
            id: "",
            slug: "",
            fullName: org!.name,
            title: null,
            type: p.type as ProfessionalType,
            photoUrl: null,
          }
        : {
            id: p.id,
            slug: p.slug,
            fullName: p.fullName,
            title: p.title,
            type: p.type as ProfessionalType,
            photoUrl: p.photoUrl,
          },
      client: { id: c.id, displayName: fam ? `${fam.name} (${baseName})` : baseName },
      payment: pay ? { id: pay.id, status: pay.status, reference: pay.reference } : null,
      sessionId: sess.find((s) => s.bookingId === b.id)?.id ?? null,
      // Note from the client: only the client and the professional of this booking see it (encrypted at rest)
      clientNote: viewer.kind === "staff" ? null : decryptText(b.clientNote),
      reviewed: rated.has(sess.find((s) => s.bookingId === b.id)?.id ?? ""),
      // A member cannot cancel or move an organization session; the organization does
      canCancel:
        !(org && viewer.kind === "professional") && (b.status === "HELD" || active) && b.startsAt > now,
      canReschedule:
        !(org && viewer.kind === "professional") &&
        active &&
        canReschedule(b.startsAt, now, b.rescheduleCount, policy),
      refundPercent: active ? refundPercent(b.startsAt, now, "CLIENT", policy) : 0,
      contact: viewer.kind === "client" && !org ? await contactFor(b.id, viewer.clientId) : null,
      canUnlockContact:
        viewer.kind === "client" &&
        !org &&
        p.allowContactUnlock &&
        b.price > 0 &&
        ["CONFIRMED", "COMPLETED"].includes(b.status),
      createdAt: b.createdAt.toISOString(),
      organization: org,
      assignment: b.assignmentStatus,
    });
  }
  return out;
}

export async function bookingFor(id: string, viewer: Viewer) {
  const cond =
    viewer.kind === "client"
      ? and(eq(bookings.id, id), eq(bookings.clientId, viewer.clientId))
      : viewer.kind === "professional"
        ? and(eq(bookings.id, id), eq(bookings.professionalId, viewer.professionalId), visibleToMember)
        : eq(bookings.id, id);
  const [b] = await db.select().from(bookings).where(cond);
  return b ?? null;
}
