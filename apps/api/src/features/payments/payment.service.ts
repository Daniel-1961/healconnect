// Payments (FR-05, FR-06, SRS section 12, Prompt 8).
// Flow: PaymentTransaction PENDING (unique reference) -> provider checkout -> webhook (signature checked)
// AND server-side verify call -> amount/currency checked -> SUCCESSFUL -> booking confirmed.
// Idempotent: the same provider event is processed once (unique idempotency key), and status changes
// happen under a row lock, so a webhook and a verify racing each other cannot double-confirm.
import { handlePayoutWebhook } from "../payouts/payouts.service";
import { DISCREET_PAYMENT_DESCRIPTION, type PaymentStatus } from "@healconnect/shared";
import { and, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { config, publicApiUrl } from "../../config";
import { db } from "../../db";
import {
  bookings,
  clientPackages,
  clients,
  consultationPackages,
  contactAccessRecords,
  earningEntries,
  partnerFacilities,
  paymentTransactions,
  professionals,
  refundRequests,
  transactionLogs,
  users,
} from "../../db/schema";
import { AppError, badRequest, forbidden, notFound } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { getPaymentProvider, type VerifyResult, type WebhookEvent } from "../../providers/payments";
import { newReference, onPaymentSuccessful } from "../booking/booking.service";
import { notify } from "../notifications/notify";
import { handleSubscriptionReference } from "../organizations/subscriptions.service";

type Payment = typeof paymentTransactions.$inferSelect;

// Allowed transitions (SRS 12.5). Anything else is ignored and logged.
const TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  PENDING: ["SUCCESSFUL", "FAILED", "CANCELLED", "EXPIRED"],
  SUCCESSFUL: ["REFUNDED", "PARTIALLY_REFUNDED"],
  PARTIALLY_REFUNDED: ["REFUNDED", "PARTIALLY_REFUNDED"],
  FAILED: [],
  CANCELLED: [],
  EXPIRED: ["SUCCESSFUL"], // money arrived after expiry: accept it, then the booking logic refunds if the slot is gone
  REFUNDED: [],
};
export const canTransition = (from: PaymentStatus, to: PaymentStatus) => TRANSITIONS[from].includes(to);

/** Start (or reuse) a payment for a HELD booking and return the provider checkout URL. */
export async function startBookingPayment(clientId: string, bookingId: string, providerCode?: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b || b.clientId !== clientId) throw notFound("Booking not found");
  if (b.status !== "HELD") throw badRequest("This booking does not need payment", "NOT_PAYABLE");
  if (!b.holdExpiresAt || b.holdExpiresAt < new Date())
    throw new AppError(409, "HOLD_EXPIRED", "The hold ended. Please choose a time again.");
  if (b.price <= 0) throw badRequest("This booking is free", "NOT_PAYABLE");
  return startPayment({
    clientId,
    bookingId: b.id,
    amount: b.price,
    currency: b.currency,
    providerCode,
    expiresAt: b.holdExpiresAt,
    returnPath: `/pay/return`,
  });
}

export async function startPackagePayment(clientId: string, packageId: string, currency: "ETB" | "USD") {
  const [pkg] = await db
    .select()
    .from(consultationPackages)
    .where(and(eq(consultationPackages.id, packageId), eq(consultationPackages.isActive, true)));
  if (!pkg) throw notFound("Package not found");
  const [cp] = await db
    .insert(clientPackages)
    .values({ clientId, packageId: pkg.id, sessionsRemaining: pkg.sessionCount, paid: false })
    .returning();
  return startPayment({
    clientId,
    clientPackageId: cp!.id,
    amount: currency === "USD" ? pkg.priceUsd : pkg.priceEtb,
    currency,
    returnPath: `/pay/return`,
  });
}

async function startPayment(p: {
  clientId: string;
  bookingId?: string;
  clientPackageId?: string;
  amount: number;
  currency: "ETB" | "USD";
  providerCode?: string;
  expiresAt?: Date;
  returnPath: string;
}) {
  const provider = getPaymentProvider(p.providerCode);
  // Reuse an open payment for the same booking (user pressed Pay twice)
  if (p.bookingId) {
    const [open] = await db
      .select()
      .from(paymentTransactions)
      .where(
        and(
          eq(paymentTransactions.bookingId, p.bookingId),
          eq(paymentTransactions.status, "PENDING"),
          eq(paymentTransactions.providerCode, provider.code),
        ),
      )
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(1);
    if (open?.checkoutUrl) {
      // The client may already have paid, failed or cancelled on that checkout: ask the provider first.
      await reconcileOne(open);
      const [cur] = await db
        .select({ status: paymentTransactions.status })
        .from(paymentTransactions)
        .where(eq(paymentTransactions.id, open.id));
      if (cur!.status === "PENDING")
        return {
          paymentId: open.id,
          reference: open.reference,
          checkoutUrl: open.checkoutUrl,
          status: cur!.status,
        };
      // Already paid: nothing to pay again; the client app shows the confirmation instead.
      if (cur!.status === "SUCCESSFUL")
        return { paymentId: open.id, reference: open.reference, checkoutUrl: null, status: cur!.status };
      // FAILED or CANCELLED: start a fresh checkout below.
    }
  }
  const [user] = await db
    .select({ email: users.email, phone: users.phone })
    .from(clients)
    .innerJoin(users, eq(users.id, clients.userId))
    .where(eq(clients.id, p.clientId));
  const reference = newReference();
  const [pay] = await db
    .insert(paymentTransactions)
    .values({
      reference,
      clientId: p.clientId,
      bookingId: p.bookingId ?? null,
      clientPackageId: p.clientPackageId ?? null,
      amount: p.amount,
      currency: p.currency,
      status: "PENDING",
      providerCode: provider.code,
      description: DISCREET_PAYMENT_DESCRIPTION, // FR-16: discreet statement text
      expiresAt: p.expiresAt ?? new Date(Date.now() + 30 * 60_000),
    })
    .returning();
  try {
    const { checkoutUrl } = await provider.initialize({
      reference,
      amount: p.amount,
      currency: p.currency,
      description: DISCREET_PAYMENT_DESCRIPTION,
      email: user?.email,
      phone: user?.phone,
      returnUrl: `${config.WEB_URL}${p.returnPath}?ref=${encodeURIComponent(reference)}`,
      callbackUrl: `${publicApiUrl}/payments/webhook/${provider.code.toLowerCase()}`,
    });
    await db.update(paymentTransactions).set({ checkoutUrl }).where(eq(paymentTransactions.id, pay!.id));
    await db
      .insert(transactionLogs)
      .values({ paymentId: pay!.id, event: "initialized", toStatus: "PENDING", source: "CLIENT" });
    return { paymentId: pay!.id, reference, checkoutUrl, status: "PENDING" as const };
  } catch (err) {
    await db
      .update(paymentTransactions)
      .set({ status: "FAILED", failureReason: "Provider unavailable" })
      .where(eq(paymentTransactions.id, pay!.id));
    logger.error({ err: (err as Error).message }, "payment init failed");
    throw new AppError(
      502,
      "PROVIDER_UNAVAILABLE",
      "The payment service is not responding. Please try again in a minute.",
    );
  }
}

/**
 * Apply a provider result to our record. Validates amount and currency (never trust the client or webhook body alone).
 * Returns the new status.
 */
export async function applyVerifiedResult(
  paymentId: string,
  v: VerifyResult,
  source: "WEBHOOK" | "VERIFY" | "ADMIN" | "SYSTEM",
  idempotencyKey?: string,
): Promise<PaymentStatus> {
  const outcome = await db.transaction(async (tx) => {
    if (idempotencyKey) {
      const inserted = await tx
        .insert(transactionLogs)
        .values({
          paymentId,
          event: "webhook_received",
          source,
          idempotencyKey,
          payload: { status: v.status },
        })
        .onConflictDoNothing()
        .returning();
      if (!inserted.length) return { status: null as PaymentStatus | null, changed: false, duplicate: true };
    }
    const [pay] = await tx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, paymentId))
      .for("update");
    if (!pay) throw notFound();
    let to: PaymentStatus | null = v.status === "PENDING" ? null : v.status;
    let reason: string | null = null;
    if (
      to === "SUCCESSFUL" &&
      (v.amount !== pay.amount ||
        v.currency !== pay.currency ||
        (v.reference && v.reference !== pay.reference))
    ) {
      to = "FAILED";
      reason = "Amount or currency did not match";
      logger.warn({ ref: pay.reference }, "payment amount mismatch");
    }
    if (!to || !canTransition(pay.status as PaymentStatus, to)) {
      await tx
        .insert(transactionLogs)
        .values({ paymentId, event: "ignored", fromStatus: pay.status, toStatus: to, source });
      return { status: pay.status as PaymentStatus, changed: false, duplicate: false };
    }
    await tx
      .update(paymentTransactions)
      .set({
        status: to,
        providerRef: v.providerRef ?? pay.providerRef,
        methodCode: v.method ?? pay.methodCode,
        verifiedAt: new Date(),
        failureReason: reason,
      })
      .where(eq(paymentTransactions.id, paymentId));
    await tx.insert(transactionLogs).values({
      paymentId,
      event: "status_changed",
      fromStatus: pay.status,
      toStatus: to,
      source,
      payload: reason ? { reason } : null,
    });
    return { status: to, changed: true, duplicate: false, pay };
  });

  if (outcome.changed && outcome.status === "SUCCESSFUL" && "pay" in outcome && outcome.pay) {
    const pay = outcome.pay;
    if (pay.bookingId) await onPaymentSuccessful(pay.bookingId);
    if (pay.clientPackageId)
      await db.update(clientPackages).set({ paid: true }).where(eq(clientPackages.id, pay.clientPackageId));
  }
  if (outcome.duplicate) {
    const [p] = await db
      .select({ status: paymentTransactions.status })
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, paymentId));
    return p!.status as PaymentStatus;
  }
  return outcome.status!;
}

/** Webhook: signature checked by the provider adapter; then we re-verify with the provider before crediting. */
export async function handleWebhook(
  providerCode: string,
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
) {
  const provider = getPaymentProvider(providerCode);
  const event: WebhookEvent | null = provider.parseWebhook(rawBody, headers);
  if (!event) throw new AppError(401, "BAD_SIGNATURE", "Invalid signature");
  // A transfer to a professional or an organization (verified with Chapa before anything changes)
  if (event.kind === "PAYOUT") {
    await handlePayoutWebhook(event.reference);
    return { ok: true };
  }
  const [pay] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.reference, event.reference));
  if (!pay) {
    // Organizations' subscription payments have their own table; they are verified with the provider too
    if (await handleSubscriptionReference(event.reference)) return { ok: true };
    logger.warn("webhook for unknown reference");
    return { ok: true }; // acknowledge so the provider stops retrying
  }
  const verified = await provider.verify(pay.reference); // server-side verify: the webhook body alone is not trusted
  await applyVerifiedResult(pay.id, verified, "WEBHOOK", event.eventId);
  return { ok: true };
}

/** Called when the client returns from checkout, and by the poller: verify a pending payment. */
export async function verifyPayment(reference: string, clientId?: string) {
  const [pay] = await db
    .select()
    .from(paymentTransactions)
    .where(eq(paymentTransactions.reference, reference));
  if (!pay || (clientId && pay.clientId !== clientId)) throw notFound("Payment not found");
  if (pay.status === "PENDING" && pay.providerCode !== "FREE") {
    const v = await getPaymentProvider(pay.providerCode).verify(reference);
    await applyVerifiedResult(pay.id, v, "VERIFY");
  }
  const [fresh] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.id, pay.id));
  const [b] = fresh!.bookingId
    ? await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, fresh!.bookingId))
    : [];
  return {
    reference,
    status: fresh!.status,
    bookingId: fresh!.bookingId,
    bookingStatus: b?.status ?? null,
    amount: fresh!.amount,
    currency: fresh!.currency,
  };
}

/** Refund through the provider and record it. Partial refunds supported. */
export async function processRefund(
  paymentId: string,
  amount: number,
  reason: string,
  opts: {
    automatic: boolean;
    bookingId?: string | null;
    requestedBy?: string | null;
    decidedBy?: string | null;
  },
) {
  const [pay] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.id, paymentId));
  if (!pay) throw notFound();
  if (!["SUCCESSFUL", "PARTIALLY_REFUNDED"].includes(pay.status))
    throw badRequest("Only successful payments can be refunded");
  const remaining = pay.amount - pay.refundedAmount;
  const amt = Math.min(amount, remaining);
  if (amt <= 0) return null;
  const [req] = await db
    .insert(refundRequests)
    .values({
      paymentId,
      bookingId: opts.bookingId ?? pay.bookingId,
      amount: amt,
      reason,
      status: "APPROVED",
      isAutomatic: opts.automatic,
      requestedBy: opts.requestedBy ?? null,
      decidedBy: opts.decidedBy ?? null,
      decidedAt: new Date(),
    })
    .returning();
  return sendRefund(pay, req!, opts.automatic);
}

/** Admin: try a FAILED refund again (same amount, same reason). */
export async function retryRefund(refundId: string) {
  const [req] = await db.select().from(refundRequests).where(eq(refundRequests.id, refundId));
  if (!req) throw notFound("Refund not found");
  if (req.status !== "FAILED") throw badRequest("Only failed refunds can be retried", "NOT_RETRYABLE");
  const [pay] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.id, req.paymentId));
  if (
    !pay ||
    !["SUCCESSFUL", "PARTIALLY_REFUNDED"].includes(pay.status) ||
    pay.amount - pay.refundedAmount < req.amount
  )
    throw badRequest("This payment can no longer be refunded by this amount", "NOT_RETRYABLE");
  const [claimed] = await db
    .update(refundRequests)
    .set({ status: "APPROVED", failureReason: null })
    .where(and(eq(refundRequests.id, req.id), eq(refundRequests.status, "FAILED"))) // one retry at a time
    .returning();
  if (!claimed) throw badRequest("This refund is already being retried", "NOT_RETRYABLE");
  return sendRefund(pay, claimed, false);
}

type RefundRequest = typeof refundRequests.$inferSelect;

/**
 * Ask the provider for the money back, then record it. If the provider refuses or errors, the request is
 * marked FAILED with the provider's reason (never shown as done) so an admin can see it and retry.
 */
async function sendRefund(pay: Payment, req: RefundRequest, automatic: boolean): Promise<RefundRequest> {
  const amt = req.amount;
  const reason = req.reason;
  try {
    if (pay.providerCode !== "FREE" && pay.providerCode !== "SPONSOR")
      await getPaymentProvider(pay.providerCode).refund(pay.reference, amt, reason, pay.providerRef);
  } catch (err) {
    const failureReason = ((err as Error).message || "Refund failed").slice(0, 300);
    logger.error({ err: failureReason, ref: pay.reference }, "provider refund failed");
    const [failed] = await db
      .update(refundRequests)
      .set({ status: "FAILED", failureReason })
      .where(eq(refundRequests.id, req.id))
      .returning();
    await db.insert(transactionLogs).values({
      paymentId: pay.id,
      event: "refund_failed",
      fromStatus: pay.status,
      toStatus: pay.status,
      source: automatic ? "SYSTEM" : "ADMIN",
      payload: { amount: amt, reason: failureReason },
    });
    return failed!;
  }
  // Re-read under a lock: another refund may have landed while the provider call was running.
  const result = await db.transaction(async (tx) => {
    const [cur] = await tx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, pay.id))
      .for("update");
    const newRefunded = cur!.refundedAmount + amt;
    const to: PaymentStatus = newRefunded >= cur!.amount ? "REFUNDED" : "PARTIALLY_REFUNDED";
    await tx
      .update(paymentTransactions)
      .set({ refundedAmount: newRefunded, status: to })
      .where(eq(paymentTransactions.id, pay.id));
    const [done] = await tx
      .update(refundRequests)
      .set({ status: "PROCESSED", failureReason: null })
      .where(eq(refundRequests.id, req.id))
      .returning();
    await tx.insert(transactionLogs).values({
      paymentId: pay.id,
      event: "refund",
      fromStatus: cur!.status,
      toStatus: to,
      source: automatic ? "SYSTEM" : "ADMIN",
      payload: { amount: amt },
    });
    // A fully refunded package cannot be used for more sessions (sessions already given stay paid)
    if (pay.clientPackageId && to === "REFUNDED")
      await tx
        .update(clientPackages)
        .set({ sessionsRemaining: 0 })
        .where(eq(clientPackages.id, pay.clientPackageId));
    // If the professional (or organization) was already credited, reverse their share proportionally.
    if (pay.bookingId) {
      const [earned] = await tx
        .select()
        .from(earningEntries)
        .where(and(eq(earningEntries.bookingId, pay.bookingId), eq(earningEntries.type, "SESSION_EARNING")));
      if (earned) {
        // The refunded part of the payment is taken back from the share, and from the commission on it
        const part = (n: number) => Math.round((n * amt) / pay.amount);
        const back = part(earned.amount);
        const grossBack = earned.grossAmount === null ? null : part(earned.grossAmount);
        await tx
          .insert(earningEntries)
          .values({
            // Taken back from whoever was credited: the professional or (stage O6) the organization
            professionalId: earned.professionalId,
            organizationId: earned.organizationId,
            bookingId: pay.bookingId,
            type: "REFUND_REVERSAL",
            amount: -back,
            grossAmount: grossBack === null ? null : -grossBack,
            commissionAmount: grossBack === null ? null : -(grossBack - back),
            currency: earned.currency,
            description: "Refund",
          })
          .onConflictDoNothing();
      }
    }
    return done!;
  });
  const [c] = await db.select({ userId: clients.userId }).from(clients).where(eq(clients.id, pay.clientId));
  await notify(
    c!.userId,
    "refund_done",
    { amount: pay.currency === "ETB" ? `${amt} ETB` : `$${amt}` },
    "/bookings",
  );
  return result;
}

// ---------- Reconciliation: confirm payments without waiting for the client or a webhook ----------

/** Ask the provider about one payment and apply the answer. Never throws (the provider may be down). */
async function reconcileOne(pay: Pick<Payment, "id" | "reference" | "providerCode">) {
  try {
    const v = await getPaymentProvider(pay.providerCode).verify(pay.reference);
    if (v.status !== "PENDING") await applyVerifiedResult(pay.id, v, "SYSTEM");
  } catch (err) {
    logger.warn({ err: (err as Error).message, ref: pay.reference }, "payment reconcile failed");
  }
}

const RECONCILED_PROVIDERS = ["CHAPA", "MOCK", "ARIFPAY"] as const;

/** Verify the open (PENDING) payments of one booking, for example right before its hold ends. */
export async function reconcileBookingPayments(bookingId: string) {
  const open = await db
    .select({
      id: paymentTransactions.id,
      reference: paymentTransactions.reference,
      providerCode: paymentTransactions.providerCode,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.bookingId, bookingId),
        eq(paymentTransactions.status, "PENDING"),
        inArray(paymentTransactions.providerCode, [...RECONCILED_PROVIDERS]),
      ),
    );
  for (const p of open) await reconcileOne(p);
}

/**
 * Worker sweep (every 30 s). Webhooks are the fast path, but they can be lost or blocked, and the client
 * may never come back from the checkout page. So the server itself verifies:
 * - PENDING payments older than a minute (the client may still be on the checkout page before that);
 * - payments that EXPIRED in the last hour (money that arrived after the hold ended is then confirmed or
 *   refunded by the normal rules instead of being left unnoticed).
 */
export async function reconcilePayments(now = new Date()) {
  const pending = await db
    .select({
      id: paymentTransactions.id,
      reference: paymentTransactions.reference,
      providerCode: paymentTransactions.providerCode,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.status, "PENDING"),
        inArray(paymentTransactions.providerCode, [...RECONCILED_PROVIDERS]),
        lt(paymentTransactions.createdAt, new Date(now.getTime() - 60_000)),
        gt(paymentTransactions.createdAt, new Date(now.getTime() - 2 * 86400_000)),
      ),
    )
    .orderBy(paymentTransactions.createdAt)
    .limit(50);
  const lateExpired = await db
    .select({
      id: paymentTransactions.id,
      reference: paymentTransactions.reference,
      providerCode: paymentTransactions.providerCode,
    })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.status, "EXPIRED"),
        inArray(paymentTransactions.providerCode, [...RECONCILED_PROVIDERS]),
        gt(paymentTransactions.expiresAt, new Date(now.getTime() - 3_600_000)),
      ),
    )
    .limit(50);
  for (const p of [...pending, ...lateExpired]) await reconcileOne(p);
}

// ---------- Contact access (section 5) ----------
// In-app and masked phone sessions: no personal phone/email, ever.
// In-person: clinic (or partner facility) address and phone after a successful payment.
// Personal contact: only if the professional turned it on, payment is successful, and the client asks to unlock.
// Every reveal is recorded in contact_access_records.
async function successfulPayment(bookingId: string): Promise<Payment | null> {
  const [p] = await db
    .select()
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.bookingId, bookingId),
        inArray(paymentTransactions.status, ["SUCCESSFUL", "PARTIALLY_REFUNDED"]),
      ),
    )
    .limit(1);
  return p ?? null;
}

export async function contactFor(bookingId: string, viewerClientId: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b || b.clientId !== viewerClientId) return null;
  if (!["CONFIRMED", "COMPLETED", "PENDING_ACCEPT"].includes(b.status)) return null;
  const pay = await successfulPayment(b.id);
  if (!pay) return null; // pending, failed or cancelled payments never unlock anything
  const [pro] = await db.select().from(professionals).where(eq(professionals.id, b.professionalId));
  const out: {
    clinicAddress?: string | null;
    clinicPhone?: string | null;
    personalPhone?: string | null;
    personalEmail?: string | null;
  } = {};
  if (b.sessionType === "IN_PERSON" && b.status !== "PENDING_ACCEPT") {
    if (b.facilityId) {
      const [f] = await db.select().from(partnerFacilities).where(eq(partnerFacilities.id, b.facilityId));
      out.clinicAddress = f?.address;
      out.clinicPhone = f?.phone;
    } else {
      out.clinicAddress = pro?.clinicAddress;
      out.clinicPhone = pro?.clinicPhone;
    }
    await db
      .insert(contactAccessRecords)
      .values({
        bookingId: b.id,
        clientId: b.clientId,
        professionalId: b.professionalId,
        paymentId: pay.id,
        kind: "CLINIC",
      })
      .onConflictDoNothing();
  }
  const [unlocked] = await db
    .select()
    .from(contactAccessRecords)
    .where(and(eq(contactAccessRecords.bookingId, b.id), eq(contactAccessRecords.kind, "PERSONAL")));
  if (unlocked && pro?.allowContactUnlock) {
    out.personalPhone = pro.personalPhone;
    out.personalEmail = pro.personalEmail;
  }
  return Object.keys(out).length ? out : null;
}

export async function unlockPersonalContact(bookingId: string, clientId: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
  if (!b || b.clientId !== clientId) throw notFound();
  if (!["CONFIRMED", "COMPLETED"].includes(b.status))
    throw forbidden("Contact details are shared after the booking is confirmed", "NOT_ALLOWED");
  // Organization sessions stay inside HealConnect: the member's own contact details are never shared
  if (b.organizationId)
    throw forbidden("Contact details are not shared for organization sessions", "NOT_ALLOWED");
  const [pro] = await db.select().from(professionals).where(eq(professionals.id, b.professionalId));
  if (!pro?.allowContactUnlock)
    throw forbidden("This professional keeps contact inside HealConnect", "NOT_ALLOWED");
  const pay = await successfulPayment(b.id);
  if (!pay || pay.amount === 0)
    throw forbidden("A paid booking is needed to share contact details", "NOT_ALLOWED");
  await db
    .insert(contactAccessRecords)
    .values({
      bookingId: b.id,
      clientId,
      professionalId: b.professionalId,
      paymentId: pay.id,
      kind: "PERSONAL",
    })
    .onConflictDoNothing();
  return contactFor(b.id, clientId);
}
