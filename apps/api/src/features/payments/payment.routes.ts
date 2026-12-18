// Payment routes (Prompt 8) and professional earnings / payouts.
import { MIN_PAYOUT_ETB, payoutRequestSchema, startPaymentSchema } from "@healconnect/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { config } from "../../config";
import { db } from "../../db";
import { bookings, earningEntries, payouts } from "../../db/schema";
import { audit } from "../../lib/audit";
import { encrypt } from "../../lib/crypto";
import { badRequest, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { clientIdOf, professionalIdOf, requireClient, requireProfessional } from "../../middleware/auth";
import { mockPayments } from "../../providers/payments";
import { handleSubscriptionReference } from "../organizations/subscriptions.service";
import { handleWebhook, startBookingPayment, startPackagePayment, verifyPayment } from "./payment.service";

export const paymentRouter = Router();

paymentRouter.post(
  "/payments/start",
  requireClient,
  ah(async (req, res) => {
    const { bookingId, provider } = parse(startPaymentSchema, req.body);
    res.json(await startBookingPayment(clientIdOf(req), bookingId, provider));
  }),
);

paymentRouter.post(
  "/payments/package",
  requireClient,
  ah(async (req, res) => {
    const { packageId, currency } = parse(
      z.object({ packageId: z.string().uuid(), currency: z.enum(["ETB", "USD"]).default("ETB") }),
      req.body,
    );
    res.json(await startPackagePayment(clientIdOf(req), packageId, currency));
  }),
);

paymentRouter.get(
  "/payments/:reference",
  requireClient,
  ah(async (req, res) => {
    res.json(await verifyPayment(req.params.reference!, clientIdOf(req)));
  }),
);

/** Provider webhooks. Signature verified with the raw body; always fast 200 for valid events. */
paymentRouter.post(
  "/payments/webhook/:provider",
  ah(async (req, res) => {
    const provider = req.params.provider!.toUpperCase();
    if (!["CHAPA", "MOCK", "ARIFPAY"].includes(provider)) throw notFound();
    await handleWebhook(provider, req.rawBody ?? Buffer.from(JSON.stringify(req.body)), req.headers);
    res.json({ received: true });
  }),
);

/**
 * Chapa calls the callback_url with a GET (?trx_ref=...&status=...) when a checkout ends, even if the client
 * closes the page. It is not signed, so it only triggers our own server-side verify with the provider.
 */
paymentRouter.get(
  "/payments/webhook/:provider",
  ah(async (req, res) => {
    if (req.params.provider!.toUpperCase() !== "CHAPA") throw notFound();
    const ref = String(req.query.trx_ref ?? req.query.tx_ref ?? "").slice(0, 100);
    // Unknown reference (maybe a subscription payment) or provider down: the sweep retries
    if (ref) await verifyPayment(ref).catch(() => handleSubscriptionReference(ref).catch(() => undefined));
    res.json({ received: true });
  }),
);

/** Dev only: the mock checkout page calls this; it sends a signed webhook like a real provider. */
if (config.NODE_ENV !== "production") {
  paymentRouter.post(
    "/payments/mock/complete",
    ah(async (req, res) => {
      const { reference, outcome } = parse(
        z.object({ reference: z.string(), outcome: z.enum(["SUCCESSFUL", "FAILED", "CANCELLED"]) }),
        req.body,
      );
      mockPayments.setOutcome(reference, outcome);
      const { body, signature } = mockPayments.signedWebhook(reference, outcome);
      await handleWebhook("MOCK", Buffer.from(body), { "x-mock-signature": signature });
      res.json({ ok: true });
    }),
  );
}

// ---------- Earnings and payouts (Prompt 8) ----------
async function balances(professionalId: string) {
  const rows = await db
    .select({
      currency: earningEntries.currency,
      total: sql<number>`coalesce(sum(${earningEntries.amount}),0)::int`,
    })
    .from(earningEntries)
    .where(eq(earningEntries.professionalId, professionalId))
    .groupBy(earningEntries.currency);
  return {
    ETB: rows.find((r) => r.currency === "ETB")?.total ?? 0,
    USD: rows.find((r) => r.currency === "USD")?.total ?? 0,
  };
}

const LEDGER_PAGE = 20;

// Earnings (PRO-12, PRO-13): each line says which session it is for, and the list comes in pages
paymentRouter.get(
  "/pro/earnings",
  requireProfessional,
  ah(async (req, res) => {
    const { page } = parse(z.object({ page: z.coerce.number().int().min(0).max(500).default(0) }), req.query);
    const professionalId = professionalIdOf(req);
    const [ledger, history] = await Promise.all([
      db
        .select({
          id: earningEntries.id,
          type: earningEntries.type,
          amount: earningEntries.amount,
          currency: earningEntries.currency,
          description: earningEntries.description,
          createdAt: earningEntries.createdAt,
          bookingId: earningEntries.bookingId,
          sessionStartsAt: bookings.startsAt,
          sessionType: bookings.sessionType,
        })
        .from(earningEntries)
        .leftJoin(bookings, eq(bookings.id, earningEntries.bookingId))
        .where(eq(earningEntries.professionalId, professionalId))
        .orderBy(desc(earningEntries.createdAt), desc(earningEntries.id))
        .limit(LEDGER_PAGE + 1)
        .offset(page * LEDGER_PAGE),
      db
        .select({
          id: payouts.id,
          amount: payouts.amount,
          currency: payouts.currency,
          method: payouts.method,
          accountNumberMasked: payouts.accountNumberMasked,
          status: payouts.status,
          rejectReason: payouts.rejectReason,
          createdAt: payouts.createdAt,
          paidAt: payouts.paidAt,
        })
        .from(payouts)
        .where(eq(payouts.professionalId, professionalId))
        .orderBy(desc(payouts.createdAt)),
    ]);
    res.json({
      balance: await balances(professionalId),
      minPayoutEtb: MIN_PAYOUT_ETB,
      ledger: ledger.slice(0, LEDGER_PAGE),
      hasMore: ledger.length > LEDGER_PAGE,
      payouts: history,
    });
  }),
);

paymentRouter.post(
  "/pro/payouts",
  requireProfessional,
  ah(async (req, res) => {
    const input = parse(payoutRequestSchema, req.body);
    const professionalId = professionalIdOf(req);
    const created = await db.transaction(async (tx) => {
      // Lock this professional's ledger rows to avoid two payouts racing past the balance check
      await tx.execute(
        sql`SELECT 1 FROM ${earningEntries} WHERE ${earningEntries.professionalId} = ${professionalId} FOR UPDATE`,
      );
      const [bal] = await tx
        .select({ total: sql<number>`coalesce(sum(${earningEntries.amount}),0)::int` })
        .from(earningEntries)
        .where(and(eq(earningEntries.professionalId, professionalId), eq(earningEntries.currency, "ETB")));
      if ((bal?.total ?? 0) < input.amountEtb)
        throw badRequest("The amount is more than your available balance", "INSUFFICIENT_BALANCE");
      const [p] = await tx
        .insert(payouts)
        .values({
          professionalId,
          amount: input.amountEtb,
          currency: "ETB",
          method: input.method,
          accountName: input.accountName,
          accountNumberMasked: `•••• ${input.accountNumber.slice(-4)}`,
          accountNumberEncrypted: encrypt(input.accountNumber),
          bankName: input.bankName ?? null,
        })
        .returning();
      // Reserve the amount now; given back if the payout is rejected.
      await tx.insert(earningEntries).values({
        professionalId,
        payoutId: p!.id,
        type: "PAYOUT",
        amount: -input.amountEtb,
        currency: "ETB",
        description: "Payout request",
      });
      return p!;
    });
    await audit(req, "payout.requested", "payout", created.id, { amount: created.amount });
    res.status(201).json({ id: created.id, status: created.status, amount: created.amount });
  }),
);
