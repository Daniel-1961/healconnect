// Organizations, stage O6: earnings, payouts and reviews.
// Completed organization sessions credit the organization (fee minus the platform commission); refunds come
// out of the same balance. The owner asks for payouts to the organization's account. Clients rate the
// organization; the owner or a manager can reply. Which member gave a session is never shown with a review.
import {
  MIN_PAYOUT_ETB,
  orgPayoutRequestSchema,
  payoutAccountSchema,
  orgReviewReplySchema,
  type OrgEarningsDto,
  type OrgReviewDto,
  type ProOrgSessionDto,
} from "@healconnect/shared";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { bookings, earningEntries, organizations, payouts, professionals, reviews } from "../../db/schema";
import { audit } from "../../lib/audit";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { professionalIdOf, requireProfessional } from "../../middleware/auth";
import {
  accountColumns,
  payeeBalance,
  payoutColumns,
  payoutTerms,
  ledgerSplit,
  publicAccount,
  requestPayout,
  savedAccount,
} from "../payouts/payouts.service";
import { isPublic } from "./calendar.service";
import { ctx, requireOrgStaff, requireOwner } from "./people.routes";
import { orgBalanceEtb, settleInvoice } from "./subscriptions.service";

export const orgMoneyRouter = Router();

const LEDGER_PAGE = 20;

// ---------- Earnings and payouts (owner) ----------

orgMoneyRouter.get(
  "/org/earnings",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const { page } = parse(z.object({ page: z.coerce.number().int().min(0).max(500).default(0) }), req.query);
    const [ledger, history, balanceEtb] = await Promise.all([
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
          startsAt: bookings.startsAt,
          sessionType: bookings.sessionType,
          durationMinutes: bookings.durationMinutes,
          memberName: professionals.fullName,
        })
        .from(earningEntries)
        .leftJoin(bookings, eq(bookings.id, earningEntries.bookingId))
        .leftJoin(professionals, eq(professionals.id, bookings.professionalId))
        .where(eq(earningEntries.organizationId, c.org.id))
        .orderBy(desc(earningEntries.createdAt), desc(earningEntries.id))
        .limit(LEDGER_PAGE + 1)
        .offset(page * LEDGER_PAGE),
      db
        .select(payoutColumns)
        .from(payouts)
        .where(eq(payouts.organizationId, c.org.id))
        .orderBy(desc(payouts.createdAt))
        .limit(50),
      orgBalanceEtb(c.org.id),
    ]);
    const o = c.org;
    const dto: OrgEarningsDto = {
      balanceEtb,
      minPayoutEtb: MIN_PAYOUT_ETB,
      withdraw: await payeeBalance({ organizationId: o.id }),
      terms: await payoutTerms(),
      payoutAccount: publicAccount(savedAccount(o)),
      ledger: ledger.slice(0, LEDGER_PAGE).map((l) => ({
        id: l.id,
        type: l.type,
        amount: l.amount,
        currency: l.currency,
        description: l.description,
        split: ledgerSplit(l),
        createdAt: l.createdAt.toISOString(),
        session:
          l.startsAt && l.sessionType && l.durationMinutes
            ? {
                startsAt: l.startsAt.toISOString(),
                sessionType: l.sessionType,
                durationMinutes: l.durationMinutes,
                memberName: l.memberName ?? "",
              }
            : null,
      })),
      hasMore: ledger.length > LEDGER_PAGE,
      payouts: history.map((p) => ({
        ...p,
        createdAt: p.createdAt.toISOString(),
        paidAt: p.paidAt?.toISOString() ?? null,
      })),
    };
    res.json(dto);
  }),
);

/** The owner asks for a payout to the organization's account. The amount is reserved at once. */
orgMoneyRouter.post(
  "/org/payouts",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const { amountEtb } = parse(orgPayoutRequestSchema, req.body);
    const account = savedAccount(c.org);
    if (!account) throw badRequest("Add the organization's payout account first", "NO_PAYOUT_ACCOUNT");
    const p = await requestPayout({ organizationId: c.org.id }, amountEtb, account, MIN_PAYOUT_ETB);
    await audit(req, "org.payout_requested", "payout", p.id, {
      amount: p.amount,
      fee: p.feeAmount,
      automatic: p.automatic,
    });
    res
      .status(201)
      .json({ id: p.id, status: p.status, amount: p.amount, feeAmount: p.feeAmount, automatic: p.automatic });
  }),
);

/** The owner changes where payouts go. Only the masked number is ever shown again. */
orgMoneyRouter.put(
  "/org/payout-account",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const cols = await accountColumns(parse(payoutAccountSchema, req.body));
    await db.update(organizations).set(cols).where(eq(organizations.id, c.org.id));
    await audit(req, "org.payout_account_changed", "organization", c.org.id, { bank: cols.payoutBankName });
    res.json({ ok: true });
  }),
);

/** The owner pays an open invoice from the organization's earnings. */
orgMoneyRouter.post(
  "/org/subscription/invoices/:id/pay-from-balance",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const [inv] = await db
      .execute<{ organization_id: string; status: string; amount_etb: number }>(
        sql`SELECT organization_id, status, amount_etb FROM subscription_invoices WHERE id = ${req.params.id!}`,
      )
      .then((r) => r.rows);
    if (!inv || inv.organization_id !== c.org.id) throw notFound();
    if (inv.status !== "OPEN") throw conflict("This invoice is already settled", "INVOICE_SETTLED");
    if ((await orgBalanceEtb(c.org.id)) < inv.amount_etb)
      throw badRequest("The balance does not cover this invoice", "INSUFFICIENT_BALANCE");
    const ok = await settleInvoice(req.params.id!, "PAID", "BALANCE", req.user!.id);
    if (!ok) throw badRequest("The balance does not cover this invoice", "INSUFFICIENT_BALANCE");
    await audit(req, "org.invoice_paid_from_balance", "organization", c.org.id, { invoiceId: req.params.id });
    res.json({ ok: true });
  }),
);

// ---------- A member's organization sessions (on their own earnings page) ----------

orgMoneyRouter.get(
  "/pro/org-sessions",
  requireProfessional,
  ah(async (req, res) => {
    const rows = await db
      .select({
        id: bookings.id,
        startsAt: bookings.startsAt,
        sessionType: bookings.sessionType,
        durationMinutes: bookings.durationMinutes,
        status: bookings.status,
        organization: organizations.name,
      })
      .from(bookings)
      .innerJoin(organizations, eq(organizations.id, bookings.organizationId))
      .where(
        and(
          eq(bookings.professionalId, professionalIdOf(req)),
          isNotNull(bookings.organizationId),
          inArray(bookings.status, ["COMPLETED", "NO_SHOW"]),
        ),
      )
      .orderBy(desc(bookings.startsAt))
      .limit(50);
    const out: ProOrgSessionDto[] = rows.map((r) => ({ ...r, startsAt: r.startsAt.toISOString() }));
    res.json(out);
  }),
);

// ---------- Reviews ----------

const reviewCols = {
  id: reviews.id,
  rating: reviews.rating,
  text: reviews.text,
  tags: reviews.tags,
  reply: reviews.reply,
  repliedAt: reviews.repliedAt,
  createdAt: reviews.createdAt,
  status: reviews.status,
};
const toReview = (
  r: {
    id: string;
    rating: number;
    text: string | null;
    tags: string[];
    reply: string | null;
    repliedAt: Date | null;
    createdAt: Date;
    status: string;
  },
  withStatus: boolean,
): OrgReviewDto => ({
  id: r.id,
  rating: r.rating,
  text: r.text,
  tags: r.tags,
  reply: r.reply,
  repliedAt: r.repliedAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
  ...(withStatus ? { status: r.status } : {}),
});

/** Public: approved reviews of a live organization. */
orgMoneyRouter.get(
  "/organizations/:slug/reviews",
  ah(async (req, res) => {
    const { page } = parse(z.object({ page: z.coerce.number().int().min(0).max(200).default(0) }), req.query);
    const [org] = await db.select().from(organizations).where(eq(organizations.slug, req.params.slug!));
    if (!org || !isPublic(org)) throw notFound("We could not find this organization", "ORG_NOT_FOUND");
    const rows = await db
      .select(reviewCols)
      .from(reviews)
      .where(and(eq(reviews.organizationId, org.id), eq(reviews.status, "APPROVED")))
      .orderBy(desc(reviews.createdAt))
      .limit(21)
      .offset(page * 20);
    res.json({ items: rows.slice(0, 20).map((r) => toReview(r, false)), hasMore: rows.length > 20 });
  }),
);

/** Owner and managers: approved and waiting reviews (rejected ones are not shown). */
orgMoneyRouter.get(
  "/org/reviews",
  ...requireOrgStaff,
  ah(async (_req, res) => {
    const rows = await db
      .select(reviewCols)
      .from(reviews)
      .where(
        and(eq(reviews.organizationId, ctx(res).org.id), inArray(reviews.status, ["APPROVED", "PENDING"])),
      )
      .orderBy(desc(reviews.createdAt))
      .limit(200);
    res.json(rows.map((r) => toReview(r, true)));
  }),
);

/** One public reply per review, by the owner or a manager. */
orgMoneyRouter.post(
  "/org/reviews/:id/reply",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const { reply } = parse(orgReviewReplySchema, req.body);
    const [r] = await db
      .select()
      .from(reviews)
      .where(and(eq(reviews.id, req.params.id!), eq(reviews.organizationId, c.org.id)));
    if (!r || r.status !== "APPROVED") throw notFound();
    if (r.reply) throw badRequest("You already replied to this review", "ALREADY_REPLIED");
    await db.update(reviews).set({ reply, repliedAt: new Date() }).where(eq(reviews.id, r.id));
    await audit(req, "org.review_reply", "review", r.id);
    res.json({ ok: true });
  }),
);
