// Background job handlers (Prompt 7 hold expiry, Prompt 10 reminders and delivery).
import { sweepPayouts } from "./features/payouts/payouts.service";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { bookings, clients, professionals } from "./db/schema";
import {
  acceptDeadlinePassed,
  completeBooking,
  expireHold,
  sweep,
  warnHoldExpiring,
} from "./features/booking/booking.service";
import { autoBridge, releasePhone } from "./features/calls/phone.service";
import { deliver, notify, type NotifyEvent } from "./features/notifications/notify";
import { reconcilePayments } from "./features/payments/payment.service";
import { sweepCarePlans } from "./features/careplans/careplans.service";
import { sweepSubscriptions } from "./features/organizations/subscriptions.service";
import { assignDeadlinePassed, sweepAssignments } from "./features/organizations/org-booking.service";
import type { Handlers } from "./lib/queue";

/** Reminder job: only sends if the booking is still confirmed at the same time (it may have moved). */
export async function sendReminder(data: Record<string, unknown>) {
  const { bookingId, kind, startsAt } = data as { bookingId: string; kind: NotifyEvent; startsAt: string };
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b || b.status !== "CONFIRMED" || b.startsAt.toISOString() !== startsAt) return;
  const [c] = await db.select({ userId: clients.userId }).from(clients).where(eq(clients.id, b.clientId));
  const [p] = await db
    .select({ userId: professionals.userId })
    .from(professionals)
    .where(eq(professionals.id, b.professionalId));
  const link = ["VIDEO", "VOICE", "CHAT"].includes(b.sessionType) ? `/session/${b.id}` : "/bookings";
  await notify(c!.userId, kind, { at: b.startsAt }, link);
  if (kind !== "reminder_24h") await notify(p!.userId, kind, { at: b.startsAt }, link);
}

export const handlers: Handlers = {
  "expire-hold": async (d) => void (await expireHold(d.bookingId as string)),
  "hold-warning": async (d) => warnHoldExpiring(d.bookingId as string, d.holdExpiresAt as string),
  "accept-deadline": async (d) => void (await acceptDeadlinePassed(d.bookingId as string)),
  // Stage O5: nobody confirmed or moved the held member in time
  "assign-deadline": async (d) => void (await assignDeadlinePassed(d.bookingId as string)),
  "complete-booking": async (d) => {
    await completeBooking(d.bookingId as string);
    await releasePhone(d.bookingId as string);
  },
  "phone-bridge": async (d) => autoBridge(d.bookingId as string, d.startsAt as string),
  reminder: sendReminder,
  deliver,
  // Payments first: a payment confirmed here keeps its hold from being released by the sweep below
  sweep: async () => {
    await reconcilePayments();
    await sweep();
    await sweepCarePlans();
    await sweepSubscriptions();
    await sweepAssignments();
    await sweepPayouts();
  },
};
