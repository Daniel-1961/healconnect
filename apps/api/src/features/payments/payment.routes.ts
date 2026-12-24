// Payment routes (Prompt 8) and professional earnings / payouts.
import {
  MIN_PAYOUT_ETB,
  payoutAccountSchema,
  payoutRequestSchema,
  startPaymentSchema,
} from "@healconnect/shared";
import { desc, eq, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { config } from "../../config";
import { db } from "../../db";
import { bookings, earningEntries, payouts, professionals } from "../../db/schema";
import {
  accountColumns,
  approveTransfer,
  ledgerSplit,
  payeeBalance,
  payoutBanks,
  payoutColumns,
  payoutTerms,
  publicAccount,
  requestPayout,
  savedAccount,
} from "../payouts/payouts.service";
import { audit } from "../../lib/audit";
import { badRequest, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import {
  clientIdOf,
  professionalIdOf,
  requireAuth,
  requireClient,
  requireProfessional,
} from "../../middleware/auth";
import { chapaApprovalSignatureOk, mockPayments } from "../../providers/payments";
import { logger } from "../../lib/logger";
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
 * Chapa transfer approval ("URL verification" in the Chapa dashboard). Chapa asks before each transfer:
 * 200 approves it, 400 refuses it. Set this address and CHAPA_APPROVAL_SECRET in the dashboard.
 */
paymentRouter.post(
  "/payments/chapa/transfer-approval",
  ah(async (req, res) => {
    const secret = config.CHAPA_APPROVAL_SECRET;
    const sig = req.headers["chapa-signature"] ?? req.headers["x-chapa-signature"];
    const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    if (!secret) {
      logger.warn("chapa transfer approval refused: CHAPA_APPROVAL_SECRET is not set");
      res.status(400).json({ approved: false });
      return;
    }
    if (!chapaApprovalSignatureOk(raw, Array.isArray(sig) ? sig[0] : sig, secret)) {
      if (config.CHAPA_APPROVAL_REQUIRE_SIGNATURE) {
        logger.warn("chapa transfer approval refused: bad signature");
        res.status(400).json({ approved: false });
        return;
      }
      logger.warn("chapa transfer approval: signature did not match; checking the payout only");
    }
    const result = await approveTransfer(req.body);
    res.status(result.approved ? 200 : 400).json({ approved: result.approved });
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
          // Session lines: fee - HealConnect's commission = this amount
          grossAmount: earningEntries.grossAmount,
          commissionAmount: earningEntries.commissionAmount,
          commissionPercent: bookings.commissionPercent,
          packageSession: sql<boolean>`${bookings.packageValue} > 0`,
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
        .select(payoutColumns)
        .from(payouts)
        .where(eq(payouts.professionalId, professionalId))
        .orderBy(desc(payouts.createdAt))
        .limit(50),
    ]);
    const [pro] = await db.select().from(professionals).where(eq(professionals.id, professionalId));
    res.json({
      balance: await balances(professionalId),
      // Money still in the waiting period cannot be withdrawn yet (Settings › Payouts)
      withdraw: await payeeBalance({ professionalId }),
      minPayoutEtb: MIN_PAYOUT_ETB,
      terms: await payoutTerms(),
      payoutAccount: publicAccount(savedAccount(pro!)),
      ledger: ledger
        .slice(0, LEDGER_PAGE)
        .map(({ grossAmount, commissionAmount, commissionPercent, packageSession, ...l }) => ({
          ...l,
          split: ledgerSplit({ grossAmount, commissionAmount, commissionPercent, packageSession }),
        })),
      hasMore: ledger.length > LEDGER_PAGE,
      payouts: history,
    });
  }),
);

/** Chapa's banks and wallets, for the payout account form. */
paymentRouter.get(
  "/payout-banks",
  requireAuth,
  ah(async (_req, res) => {
    res.json(await payoutBanks());
  }),
);

/** Save where payouts go. Automatic payouts wait 48 hours after a change. */
paymentRouter.put(
  "/pro/payout-account",
  requireProfessional,
  ah(async (req, res) => {
    const input = parse(payoutAccountSchema, req.body);
    const cols = await accountColumns(input);
    await db
      .update(professionals)
      .set(cols)
      .where(eq(professionals.id, professionalIdOf(req)));
    await audit(req, "payout.account_changed", "professional", professionalIdOf(req), {
      bank: cols.payoutBankName,
    });
    res.json({ ok: true });
  }),
);

paymentRouter.post(
  "/pro/payouts",
  requireProfessional,
  ah(async (req, res) => {
    const { amountEtb } = parse(payoutRequestSchema, req.body);
    const professionalId = professionalIdOf(req);
    const [pro] = await db.select().from(professionals).where(eq(professionals.id, professionalId));
    const account = savedAccount(pro!);
    if (!account) throw badRequest("Add your payout account first", "NO_PAYOUT_ACCOUNT");
    const p = await requestPayout({ professionalId }, amountEtb, account, MIN_PAYOUT_ETB);
    await audit(req, "payout.requested", "payout", p.id, {
      amount: p.amount,
      fee: p.feeAmount,
      automatic: p.automatic,
    });
    res
      .status(201)
      .json({ id: p.id, status: p.status, amount: p.amount, feeAmount: p.feeAmount, automatic: p.automatic });
  }),
);
