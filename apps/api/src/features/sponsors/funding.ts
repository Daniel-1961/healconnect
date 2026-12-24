// Sponsored sessions and discount codes (Prompt 20): price, reserve and release.
//
// Money rules (please confirm with finance before launch):
// - Sponsored: the sponsor covers `subsidyPercent` of the fee (ETB only). The amount is reserved from the sponsor
//   balance when the booking is made, and returned to the balance if the booking is cancelled for any reason or
//   the hold expires. Completed and missed (no-show) sessions keep the money spent.
// - Discount codes are paid by the platform: the professional still earns their share of the full fee.
// - Sponsorship and a discount code cannot be combined. Neither applies to follow-ups, packages or second opinions.
import { and, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { db, type Tx } from "../../db";
import {
  bookings,
  discountCodes,
  sponsorLedger,
  sponsorProgramProfessionals,
  sponsorPrograms,
  sponsors,
  sponsorshipApplications,
} from "../../db/schema";
import { AppError, badRequest } from "../../lib/errors";

type Booking = typeof bookings.$inferSelect;

export interface Funding {
  price: number;
  sponsorshipId: string | null;
  sponsorAmount: number;
  discountCodeId: string | null;
  discountAmount: number;
}

/** Full fee of a booking: what the client paid plus what a sponsor or a discount covered. */
/** The session's whole fee: what the client pays now, plus the sponsor's part, a discount, or a prepaid package. */
export const fullFee = (b: Pick<Booking, "price" | "sponsorAmount" | "discountAmount" | "packageValue">) =>
  b.price + b.sponsorAmount + b.discountAmount + b.packageValue;

export const normalizeCode = (code: string) => code.trim().toUpperCase();

/** Looks up a usable discount code. Throws a clear error if it cannot be used. */
export async function findUsableCode(code: string) {
  const [d] = await db
    .select()
    .from(discountCodes)
    .where(eq(discountCodes.code, normalizeCode(code)));
  if (!d || !d.isActive) throw badRequest("This code is not valid", "CODE_INVALID");
  if (d.expiresAt && d.expiresAt < new Date()) throw badRequest("This code has expired", "CODE_EXPIRED");
  if (d.maxUses != null && d.usedCount >= d.maxUses)
    throw badRequest("This code has been used up", "CODE_USED_UP");
  return d;
}

export function discountFor(
  d: typeof discountCodes.$inferSelect,
  price: number,
  currency: "ETB" | "USD",
): number {
  if (d.percentOff != null) return Math.min(price, Math.round((price * d.percentOff) / 100));
  if (currency !== "ETB") throw badRequest("This code works only for payments in ETB", "CODE_ETB_ONLY");
  return Math.min(price, d.amountOffEtb ?? 0);
}

/** Works out the client price for a booking. Nothing is reserved here; see reserveFunding. */
export async function priceFunding(
  clientId: string,
  professionalId: string,
  input: { sponsorshipId?: string; discountCode?: string; currency: "ETB" | "USD" },
  kind: Booking["kind"],
  price: number,
): Promise<Funding> {
  const none: Funding = {
    price,
    sponsorshipId: null,
    sponsorAmount: 0,
    discountCodeId: null,
    discountAmount: 0,
  };
  if (!input.sponsorshipId && !input.discountCode) return none;
  if (input.sponsorshipId && input.discountCode)
    throw badRequest("A discount code cannot be used with a sponsored session", "CANNOT_COMBINE");
  if (kind !== "STANDARD" || price <= 0)
    throw badRequest("This booking already has a special price", "CANNOT_COMBINE");

  if (input.sponsorshipId) {
    const [row] = await db
      .select({ app: sponsorshipApplications, program: sponsorPrograms, sponsor: sponsors })
      .from(sponsorshipApplications)
      .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
      .innerJoin(sponsors, eq(sponsors.id, sponsorPrograms.sponsorId))
      .where(
        and(
          eq(sponsorshipApplications.id, input.sponsorshipId),
          eq(sponsorshipApplications.clientId, clientId),
        ),
      );
    if (!row || row.app.status !== "APPROVED")
      throw badRequest("You do not have an approved sponsorship for this", "NO_SPONSORSHIP");
    if (!row.program.isActive || !row.sponsor.isActive)
      throw badRequest("This sponsored program has ended", "PROGRAM_ENDED");
    if (row.app.sessionsUsed >= row.program.maxSessionsPerClient)
      throw badRequest("You have used all sponsored sessions", "SPONSORED_SESSIONS_USED");
    if (input.currency !== "ETB") throw badRequest("Sponsored sessions are paid in ETB", "ETB_ONLY");
    const [inProgram] = await db
      .select()
      .from(sponsorProgramProfessionals)
      .where(
        and(
          eq(sponsorProgramProfessionals.programId, row.program.id),
          eq(sponsorProgramProfessionals.professionalId, professionalId),
        ),
      );
    if (!inProgram)
      throw badRequest("This professional is not part of the sponsored program", "NOT_IN_PROGRAM");
    const sponsorAmount = Math.round((price * row.program.subsidyPercent) / 100);
    if (row.sponsor.balanceEtb < sponsorAmount)
      throw new AppError(
        409,
        "SPONSOR_FUNDS_LOW",
        "This program has no funds left right now. Please contact support.",
      );
    return {
      price: price - sponsorAmount,
      sponsorshipId: row.app.id,
      sponsorAmount,
      discountCodeId: null,
      discountAmount: 0,
    };
  }

  const d = await findUsableCode(input.discountCode!);
  const discountAmount = discountFor(d, price, input.currency);
  return {
    price: price - discountAmount,
    sponsorshipId: null,
    sponsorAmount: 0,
    discountCodeId: d.id,
    discountAmount,
  };
}

/** Inside the booking transaction: take the money and the uses. Conditional updates make it safe under races. */
export async function reserveFunding(tx: Tx, b: Booking) {
  if (b.sponsorshipId) {
    const [app] = await tx
      .select({
        programId: sponsorshipApplications.programId,
        max: sponsorPrograms.maxSessionsPerClient,
        sponsorId: sponsorPrograms.sponsorId,
      })
      .from(sponsorshipApplications)
      .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
      .where(eq(sponsorshipApplications.id, b.sponsorshipId));
    const used = await tx
      .update(sponsorshipApplications)
      .set({ sessionsUsed: sql`${sponsorshipApplications.sessionsUsed} + 1` })
      .where(
        and(
          eq(sponsorshipApplications.id, b.sponsorshipId),
          lt(sponsorshipApplications.sessionsUsed, app!.max),
        ),
      )
      .returning({ id: sponsorshipApplications.id });
    if (!used.length) throw badRequest("You have used all sponsored sessions", "SPONSORED_SESSIONS_USED");
    if (b.sponsorAmount > 0) {
      const paid = await tx
        .update(sponsors)
        .set({ balanceEtb: sql`${sponsors.balanceEtb} - ${b.sponsorAmount}` })
        .where(and(eq(sponsors.id, app!.sponsorId), sql`${sponsors.balanceEtb} >= ${b.sponsorAmount}`))
        .returning({ id: sponsors.id });
      if (!paid.length)
        throw new AppError(
          409,
          "SPONSOR_FUNDS_LOW",
          "This program has no funds left right now. Please contact support.",
        );
      await tx
        .insert(sponsorLedger)
        .values({ sponsorId: app!.sponsorId, amountEtb: -b.sponsorAmount, kind: "RESERVE", bookingId: b.id });
    }
  }
  if (b.discountCodeId) {
    const used = await tx
      .update(discountCodes)
      .set({ usedCount: sql`${discountCodes.usedCount} + 1` })
      .where(
        and(
          eq(discountCodes.id, b.discountCodeId),
          or(isNull(discountCodes.maxUses), gt(discountCodes.maxUses, discountCodes.usedCount)),
        ),
      )
      .returning({ id: discountCodes.id });
    if (!used.length) throw badRequest("This code has been used up", "CODE_USED_UP");
  }
}

/** Booking cancelled or hold expired: give the sponsor money and the uses back (once). */
export async function releaseFunding(tx: Tx, b: Booking) {
  if (b.sponsorshipId) {
    const [app] = await tx
      .select({ sponsorId: sponsorPrograms.sponsorId })
      .from(sponsorshipApplications)
      .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
      .where(eq(sponsorshipApplications.id, b.sponsorshipId));
    // Guard against double release: only if this booking's reservation is still in the ledger without a release
    const [already] = await tx
      .select({ id: sponsorLedger.id })
      .from(sponsorLedger)
      .where(and(eq(sponsorLedger.bookingId, b.id), eq(sponsorLedger.kind, "RELEASE")));
    if (app && !already) {
      await tx
        .update(sponsorshipApplications)
        .set({ sessionsUsed: sql`greatest(${sponsorshipApplications.sessionsUsed} - 1, 0)` })
        .where(eq(sponsorshipApplications.id, b.sponsorshipId));
      if (b.sponsorAmount > 0) {
        await tx
          .update(sponsors)
          .set({ balanceEtb: sql`${sponsors.balanceEtb} + ${b.sponsorAmount}` })
          .where(eq(sponsors.id, app.sponsorId));
      }
      await tx
        .insert(sponsorLedger)
        .values({ sponsorId: app.sponsorId, amountEtb: b.sponsorAmount, kind: "RELEASE", bookingId: b.id });
    }
  }
  if (b.discountCodeId) {
    await tx
      .update(discountCodes)
      .set({ usedCount: sql`greatest(${discountCodes.usedCount} - 1, 0)` })
      .where(eq(discountCodes.id, b.discountCodeId));
  }
}
