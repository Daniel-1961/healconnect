// Reviews and ratings (FR-24, Prompt 16).
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import { bookings, organizations, professionals, reviews, sessions } from "../../db/schema";
import { badRequest, conflict, forbidden } from "../../lib/errors";

export async function createReview(
  clientId: string,
  input: { sessionId: string; rating: number; text?: string; tags: string[]; isAnonymous: boolean },
) {
  const [row] = await db
    .select({ booking: bookings })
    .from(sessions)
    .innerJoin(bookings, eq(bookings.id, sessions.bookingId))
    .where(eq(sessions.id, input.sessionId));
  // Only the client of a COMPLETED session can review it, once.
  if (!row || row.booking.clientId !== clientId)
    throw forbidden("You can only review your own sessions", "NOT_YOUR_SESSION");
  if (row.booking.status !== "COMPLETED")
    throw badRequest("You can rate a session after it is completed", "NOT_COMPLETED");
  try {
    const [r] = await db
      .insert(reviews)
      .values({
        sessionId: input.sessionId,
        clientId,
        professionalId: row.booking.professionalId,
        // Organization sessions are rated for the organization (stage O6); the member is kept for moderation
        organizationId: row.booking.organizationId,
        rating: input.rating,
        text: input.text || null,
        tags: input.tags,
        isAnonymous: input.isAnonymous,
        status: "PENDING",
      })
      .returning();
    return r!;
  } catch (err) {
    const code = (err as { cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code;
    if (code === "23505") throw conflict("You already rated this session", "ALREADY_REVIEWED");
    throw err;
  }
}

/** Recompute the denormalized rating used by search (approved reviews only). */
export async function refreshRating(professionalId: string) {
  const [s] = await db
    .select({
      avg: sql<number>`coalesce(avg(${reviews.rating}),0)::float`,
      count: sql<number>`count(*)::int`,
    })
    .from(reviews)
    // Organization sessions never count toward the member's own rating
    .where(
      and(
        eq(reviews.professionalId, professionalId),
        eq(reviews.status, "APPROVED"),
        isNull(reviews.organizationId),
      ),
    );
  await db
    .update(professionals)
    .set({ ratingAvg: Math.round((s?.avg ?? 0) * 10) / 10, ratingCount: s?.count ?? 0 })
    .where(eq(professionals.id, professionalId));
}

/** Stage O6: the organization's rating, from approved reviews of its sessions. */
export async function refreshOrgRating(organizationId: string) {
  const [s] = await db
    .select({
      avg: sql<number>`coalesce(avg(${reviews.rating}),0)::float`,
      count: sql<number>`count(*)::int`,
    })
    .from(reviews)
    .where(and(eq(reviews.organizationId, organizationId), eq(reviews.status, "APPROVED")));
  await db
    .update(organizations)
    .set({ ratingAvg: Math.round((s?.avg ?? 0) * 10) / 10, ratingCount: s?.count ?? 0 })
    .where(eq(organizations.id, organizationId));
}
