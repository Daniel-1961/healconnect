// Cancellation, refund and reschedule rules (FR-13, SRS 12). Pure functions. Values come from admin settings.
export interface CancellationPolicy {
  fullRefundHours: number; // cancel at least this many hours before -> 100%
  halfRefundHours: number; // at least this many hours before -> 50%
  maxReschedules: number;
}

export const DEFAULT_POLICY: CancellationPolicy = {
  fullRefundHours: 24,
  halfRefundHours: 4,
  maxReschedules: 2,
};

export type CancelledBy = "CLIENT" | "PROFESSIONAL" | "SYSTEM" | "ADMIN" | "ORGANIZATION";

/** Percent of the paid amount returned when a booking is cancelled. */
export function refundPercent(startsAt: Date, now: Date, by: CancelledBy, policy = DEFAULT_POLICY): number {
  // If the professional, the system (no accept in time, slot lost) or an admin cancels, the client gets everything back.
  if (by !== "CLIENT") return 100;
  const hours = (startsAt.getTime() - now.getTime()) / 3_600_000;
  if (hours >= policy.fullRefundHours) return 100;
  if (hours >= policy.halfRefundHours) return 50;
  return 0;
}

export function refundAmount(paid: number, percent: number): number {
  return Math.round((paid * percent) / 100);
}

/** Client can move a booking if it is far enough ahead and has not been moved too often. */
export function canReschedule(
  startsAt: Date,
  now: Date,
  rescheduleCount: number,
  policy = DEFAULT_POLICY,
): boolean {
  return (
    rescheduleCount < policy.maxReschedules &&
    (startsAt.getTime() - now.getTime()) / 3_600_000 >= policy.fullRefundHours
  );
}

/** HealConnect's commission and the professional's (or organization's) share of a fee. They add up to the fee. */
export function feeSplit(fee: number, commissionPercent: number) {
  const commission = Math.round((fee * commissionPercent) / 100);
  return { commission, payee: fee - commission };
}

/** Professional's share after platform commission. */
export function professionalShare(price: number, commissionPercent: number): number {
  return feeSplit(price, commissionPercent).payee;
}
