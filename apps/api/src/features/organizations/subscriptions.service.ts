// Organizations, stage O3: the monthly subscription.
// - The platform admin makes plans and picks one for each approved organization (optionally its own price).
// - Picking a plan creates the first invoice. Its month starts the day it is paid.
// - A week before a paid month ends, the next month's invoice is created (due the day the month ends).
// - Reminders on the due day, 3 days and 6 days after; 7 days after the due day the organization is paused
//   (hidden, no new bookings; booked sessions still happen). Paying un-pauses it.
// - Paid by checkout (Chapa, ArifPay, mock in development) or marked paid / waived by an admin.
// Timing runs in the 30-second sweep; every step is claimed with a conditional update, so two workers never
// send the same reminder twice.
import type { OrgSubscriptionDto, OrgSubscriptionState, SubscriptionInvoiceDto } from "@healconnect/shared";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { config, publicApiUrl } from "../../config";
import { db, type Tx } from "../../db";
import {
  earningEntries,
  organizations,
  professionals,
  subscriptionInvoices,
  subscriptionPayments,
  subscriptionPlans,
  users,
} from "../../db/schema";
import { randomToken } from "../../lib/crypto";
import { AppError, badRequest, conflict, notFound } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { getPaymentProvider, type VerifyResult } from "../../providers/payments";
import { notify, type NotifyEvent } from "../notifications/notify";

type Org = typeof organizations.$inferSelect;
type Invoice = typeof subscriptionInvoices.$inferSelect;
type Plan = typeof subscriptionPlans.$inferSelect;
type SubPayment = typeof subscriptionPayments.$inferSelect;

export const DAY = 86400_000;
export const RENEW_BEFORE_DAYS = 7;
export const GRACE_DAYS = 7;
/** Reminders after the due day: on the day, after 3 days, after 6 days. */
const REMINDER_DAYS = [0, 3, 6];
const DESCRIPTION = "HealConnect subscription";

/** The same day next month (Jan 31 -> Feb 28/29), in UTC. */
export function addMonth(d: Date): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const out = new Date(d);
  out.setUTCFullYear(y, m, Math.min(d.getUTCDate(), last));
  return out;
}

const etb = (n: number) => `${n.toLocaleString("en-US")} ETB`;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function priceOf(org: Pick<Org, "customMonthlyPriceEtb">, plan: Pick<Plan, "monthlyPriceEtb"> | null) {
  if (org.customMonthlyPriceEtb !== null && org.customMonthlyPriceEtb !== undefined)
    return org.customMonthlyPriceEtb;
  return plan?.monthlyPriceEtb ?? null;
}

async function ownerUserId(org: Pick<Org, "ownerProfessionalId">): Promise<string | null> {
  const [p] = await db
    .select({ userId: professionals.userId })
    .from(professionals)
    .where(eq(professionals.id, org.ownerProfessionalId));
  return p?.userId ?? null;
}
async function tellOwner(org: Org, event: NotifyEvent, vars: Parameters<typeof notify>[2] = {}) {
  const uid = await ownerUserId(org);
  if (uid) await notify(uid, event, vars, "/org/subscription");
}

// ---------- State ----------

export function invoiceDto(i: Invoice, now = new Date()): SubscriptionInvoiceDto {
  return {
    id: i.id,
    planName: i.planName,
    amountEtb: i.amountEtb,
    status: i.status,
    isFirst: i.isFirst,
    periodStart: iso(i.periodStart),
    periodEnd: iso(i.periodEnd),
    dueAt: i.dueAt.toISOString(),
    paidAt: iso(i.paidAt),
    paidVia: i.paidVia,
    note: i.note,
    overdue: i.status === "OPEN" && !i.isFirst && i.dueAt.getTime() <= now.getTime(),
  };
}

export function subscriptionState(org: Org, open: Invoice[], now = new Date()): OrgSubscriptionState {
  if (org.pausedAt) return "PAUSED";
  if (!org.paidUntil) return org.planId ? "FIRST_PAYMENT_DUE" : "NO_PLAN";
  const renewal = open.filter((i) => !i.isFirst);
  if (renewal.some((i) => i.dueAt.getTime() <= now.getTime())) return "OVERDUE";
  if (renewal.length > 0) return "DUE";
  return "ACTIVE";
}

export async function subscriptionDto(org: Org, now = new Date()): Promise<OrgSubscriptionDto> {
  const [plan] = org.planId
    ? await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, org.planId))
    : [];
  const invoices = await db
    .select()
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.organizationId, org.id))
    .orderBy(desc(subscriptionInvoices.createdAt));
  const open = invoices.filter((i) => i.status === "OPEN");
  const overdue = open.filter((i) => !i.isFirst).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())[0];
  return {
    state: subscriptionState(org, open, now),
    plan: plan ? { id: plan.id, name: plan.name, memberLimit: plan.memberLimit } : null,
    priceEtb: priceOf(org, plan ?? null),
    customMonthlyPriceEtb: org.customMonthlyPriceEtb,
    paidUntil: iso(org.paidUntil),
    pausedAt: iso(org.pausedAt),
    graceEndsAt:
      overdue && !org.pausedAt ? new Date(overdue.dueAt.getTime() + GRACE_DAYS * DAY).toISOString() : null,
    invoices: invoices.map((i) => invoiceDto(i, now)),
    balanceEtb: await orgBalanceEtb(org.id),
  };
}

/** Short summary for the /org overview. */
export async function subscriptionSummary(org: Org, now = new Date()) {
  const open = await db
    .select()
    .from(subscriptionInvoices)
    .where(and(eq(subscriptionInvoices.organizationId, org.id), eq(subscriptionInvoices.status, "OPEN")));
  return { state: subscriptionState(org, open, now), paidUntil: iso(org.paidUntil) };
}

/** The member limit of the organization's plan, or null for no limit. */
export async function memberLimitOf(org: Org): Promise<number | null> {
  if (!org.planId) return null;
  const [plan] = await db
    .select({ memberLimit: subscriptionPlans.memberLimit })
    .from(subscriptionPlans)
    .where(eq(subscriptionPlans.id, org.planId));
  return plan?.memberLimit ?? null;
}

// ---------- Plan and price (admin) ----------

/**
 * Set the plan and the organization's own price. Open invoices nobody is paying right now take the new price.
 * An approved organization without invoices gets its first one.
 */
export async function setOrgPlan(
  orgId: string,
  planId: string | null,
  customPrice: number | null | undefined,
) {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
  if (!org) throw notFound();
  let plan: Plan | undefined;
  if (planId) {
    [plan] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, planId));
    if (!plan) throw notFound("Plan not found", "PLAN_NOT_FOUND");
    if (!plan.isActive && plan.id !== org.planId) throw conflict("This plan is turned off", "PLAN_INACTIVE");
  }
  const [next] = await db
    .update(organizations)
    .set({
      planId,
      ...(customPrice !== undefined ? { customMonthlyPriceEtb: customPrice } : {}),
    })
    .where(eq(organizations.id, orgId))
    .returning();
  const price = priceOf(next!, plan ?? null);
  if (plan && price !== null) {
    // Re-price open invoices that have no checkout in progress
    const open = await db
      .select({ id: subscriptionInvoices.id })
      .from(subscriptionInvoices)
      .where(and(eq(subscriptionInvoices.organizationId, orgId), eq(subscriptionInvoices.status, "OPEN")));
    for (const i of open) {
      const [busy] = await db
        .select({ id: subscriptionPayments.id })
        .from(subscriptionPayments)
        .where(and(eq(subscriptionPayments.invoiceId, i.id), eq(subscriptionPayments.status, "PENDING")))
        .limit(1);
      if (!busy)
        await db
          .update(subscriptionInvoices)
          .set({ amountEtb: price, planName: plan.name })
          .where(eq(subscriptionInvoices.id, i.id));
    }
    if (next!.status === "APPROVED") await ensureFirstInvoice(next!, plan, price);
  }
  // Read again: a free first invoice was settled above and changed paidUntil
  const [fresh] = await db.select().from(organizations).where(eq(organizations.id, orgId));
  return fresh!;
}

async function ensureFirstInvoice(org: Org, plan: Plan, price: number) {
  const [any] = await db
    .select({ id: subscriptionInvoices.id })
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.organizationId, org.id))
    .limit(1);
  if (any || org.paidUntil) return;
  const [inv] = await db
    .insert(subscriptionInvoices)
    .values({
      organizationId: org.id,
      planName: plan.name,
      amountEtb: price,
      isFirst: true,
      dueAt: new Date(),
    })
    .returning();
  if (price === 0) await settleInvoice(inv!.id, "PAID", "FREE");
  else await tellOwner(org, "org_invoice_ready", { amount: etb(price) });
}

/** Called when an organization is approved: if the admin already picked a plan, its first invoice is made. */
export async function onOrgApproved(orgId: string) {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
  if (!org?.planId) return;
  const [plan] = await db.select().from(subscriptionPlans).where(eq(subscriptionPlans.id, org.planId));
  const price = priceOf(org, plan ?? null);
  if (plan && price !== null) await ensureFirstInvoice(org, plan, price);
}

// ---------- Settling an invoice ----------

/**
 * Mark an invoice paid or waived. The first invoice's month starts now. The organization is paid until the end
 * of the month, and un-paused when nothing overdue is left. Returns false if the invoice was not open.
 */
export async function settleInvoice(
  invoiceId: string,
  status: "PAID" | "WAIVED",
  via: "CHECKOUT" | "ADMIN" | "FREE" | "BALANCE",
  actorUserId?: string,
  note?: string,
  now = new Date(),
): Promise<boolean> {
  const result = await db.transaction(async (tx) => {
    const [inv] = await tx
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, invoiceId))
      .for("update");
    if (!inv || inv.status !== "OPEN") return null;
    const [org] = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, inv.organizationId))
      .for("update");
    if (!org) return null;
    // Stage O6: paid from the organization's earnings. Only when the balance covers all of it.
    if (via === "BALANCE") {
      await tx.execute(
        sql`SELECT 1 FROM ${earningEntries} WHERE ${earningEntries.organizationId} = ${org.id} FOR UPDATE`,
      );
      if ((await orgBalanceEtb(org.id, tx)) < inv.amountEtb) return null;
      await tx.insert(earningEntries).values({
        organizationId: org.id,
        invoiceId: inv.id,
        type: "SUBSCRIPTION",
        amount: -inv.amountEtb,
        currency: "ETB",
        description: `Subscription: ${inv.planName}`,
      });
    }
    // A first invoice paid after the organization already has a month (should not happen) is treated as a renewal
    const start = inv.periodStart ?? (org.paidUntil && org.paidUntil > now ? org.paidUntil : now);
    const end = inv.periodEnd ?? addMonth(start);
    await tx
      .update(subscriptionInvoices)
      .set({
        status,
        paidAt: now,
        paidVia: via,
        note: note ?? inv.note,
        actorUserId: actorUserId ?? null,
        periodStart: start,
        periodEnd: end,
      })
      .where(eq(subscriptionInvoices.id, inv.id));
    const paidUntil = org.paidUntil && org.paidUntil > end ? org.paidUntil : end;
    // Still paused only if another invoice is past its grace period
    const [stillLate] = await tx
      .select({ id: subscriptionInvoices.id })
      .from(subscriptionInvoices)
      .where(
        and(
          eq(subscriptionInvoices.organizationId, org.id),
          eq(subscriptionInvoices.status, "OPEN"),
          ne(subscriptionInvoices.id, inv.id),
          eq(subscriptionInvoices.isFirst, false),
          lte(subscriptionInvoices.dueAt, new Date(now.getTime() - GRACE_DAYS * DAY)),
        ),
      )
      .limit(1);
    const [next] = await tx
      .update(organizations)
      .set({ paidUntil, pausedAt: stillLate ? org.pausedAt : null })
      .where(eq(organizations.id, org.id))
      .returning();
    return { org: next!, paidUntil };
  });
  if (!result) return false;
  if (via !== "FREE") await tellOwner(result.org, "org_invoice_paid", { date: result.paidUntil });
  return true;
}

// ---------- Checkout ----------

function newSubReference() {
  return `SUB-${randomToken(9)
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 12)
    .toUpperCase()}`;
}

/** Start (or reuse) a checkout for an open invoice. Only the owner pays. */
export async function startInvoicePayment(
  org: Org,
  invoiceId: string,
  userId: string,
  providerCode?: string,
) {
  const [inv] = await db
    .select()
    .from(subscriptionInvoices)
    .where(and(eq(subscriptionInvoices.id, invoiceId), eq(subscriptionInvoices.organizationId, org.id)));
  if (!inv) throw notFound();
  if (inv.status !== "OPEN" || inv.amountEtb <= 0)
    throw badRequest("This invoice does not need payment", "NOT_PAYABLE");
  const provider = getPaymentProvider(providerCode);
  const [open] = await db
    .select()
    .from(subscriptionPayments)
    .where(
      and(
        eq(subscriptionPayments.invoiceId, inv.id),
        eq(subscriptionPayments.status, "PENDING"),
        eq(subscriptionPayments.providerCode, provider.code),
        eq(subscriptionPayments.amount, inv.amountEtb),
      ),
    )
    .orderBy(desc(subscriptionPayments.createdAt))
    .limit(1);
  if (open?.checkoutUrl) {
    await reconcileOne(open);
    const [cur] = await db.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, open.id));
    if (cur!.status === "PENDING")
      return { reference: open.reference, checkoutUrl: open.checkoutUrl, status: cur!.status };
    if (cur!.status === "SUCCESSFUL")
      return { reference: open.reference, checkoutUrl: null, status: cur!.status };
  }
  const [u] = await db
    .select({ email: users.email, phone: users.phone })
    .from(users)
    .where(eq(users.id, userId));
  const reference = newSubReference();
  const [pay] = await db
    .insert(subscriptionPayments)
    .values({
      invoiceId: inv.id,
      reference,
      amount: inv.amountEtb,
      currency: "ETB",
      providerCode: provider.code,
    })
    .returning();
  try {
    const { checkoutUrl } = await provider.initialize({
      reference,
      amount: inv.amountEtb,
      currency: "ETB",
      description: DESCRIPTION,
      email: u?.email ?? org.email,
      phone: u?.phone ?? org.phone,
      returnUrl: `${config.WEB_URL}/org/subscription?ref=${encodeURIComponent(reference)}`,
      callbackUrl: `${publicApiUrl}/payments/webhook/${provider.code.toLowerCase()}`,
    });
    await db.update(subscriptionPayments).set({ checkoutUrl }).where(eq(subscriptionPayments.id, pay!.id));
    return { reference, checkoutUrl, status: "PENDING" as const };
  } catch (err) {
    await db
      .update(subscriptionPayments)
      .set({ status: "FAILED", failureReason: "Provider unavailable" })
      .where(eq(subscriptionPayments.id, pay!.id));
    logger.error({ err: (err as Error).message }, "subscription payment init failed");
    throw new AppError(
      502,
      "PROVIDER_UNAVAILABLE",
      "The payment service is not responding. Please try again in a minute.",
    );
  }
}

/** Apply a provider answer, under a row lock. The amount and currency must match what we asked for. */
async function applyResult(paymentId: string, v: VerifyResult) {
  if (v.status === "PENDING") return;
  const changed = await db.transaction(async (tx) => {
    const [pay] = await tx
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.id, paymentId))
      .for("update");
    if (!pay || pay.status !== "PENDING") return null;
    let to: SubPayment["status"] = v.status;
    let reason: string | null = null;
    if (
      to === "SUCCESSFUL" &&
      (v.amount !== pay.amount ||
        v.currency !== pay.currency ||
        (v.reference && v.reference !== pay.reference))
    ) {
      to = "FAILED";
      reason = "Amount or currency did not match";
      logger.warn({ ref: pay.reference }, "subscription payment amount mismatch");
    }
    await tx
      .update(subscriptionPayments)
      .set({
        status: to,
        providerRef: v.providerRef ?? pay.providerRef,
        methodCode: v.method ?? pay.methodCode,
        verifiedAt: new Date(),
        failureReason: reason,
      })
      .where(eq(subscriptionPayments.id, pay.id));
    return { to, invoiceId: pay.invoiceId, reference: pay.reference };
  });
  if (changed?.to === "SUCCESSFUL") {
    const settled = await settleInvoice(changed.invoiceId, "PAID", "CHECKOUT");
    // Paid twice (for example an admin marked it paid while the owner was on the checkout page): staff refund it
    if (!settled)
      logger.warn({ ref: changed.reference }, "subscription payment for an invoice that was already settled");
  }
}

async function reconcileOne(pay: Pick<SubPayment, "id" | "reference" | "providerCode">) {
  try {
    const v = await getPaymentProvider(pay.providerCode).verify(pay.reference);
    await applyResult(pay.id, v);
  } catch (err) {
    logger.warn({ err: (err as Error).message, ref: pay.reference }, "subscription payment reconcile failed");
  }
}

/** A webhook or Chapa callback named one of our subscription references: verify it with the provider. */
export async function handleSubscriptionReference(reference: string): Promise<boolean> {
  const [pay] = await db
    .select()
    .from(subscriptionPayments)
    .where(eq(subscriptionPayments.reference, reference));
  if (!pay) return false;
  if (pay.status === "PENDING") await reconcileOne(pay);
  return true;
}

/** The owner came back from checkout: verify and say how it went. */
export async function verifyInvoicePayment(org: Org, reference: string) {
  const [row] = await db
    .select({ pay: subscriptionPayments })
    .from(subscriptionPayments)
    .innerJoin(subscriptionInvoices, eq(subscriptionInvoices.id, subscriptionPayments.invoiceId))
    .where(
      and(eq(subscriptionPayments.reference, reference), eq(subscriptionInvoices.organizationId, org.id)),
    );
  if (!row) throw notFound("Payment not found");
  if (row.pay.status === "PENDING") await reconcileOne(row.pay);
  const [fresh] = await db.select().from(subscriptionPayments).where(eq(subscriptionPayments.id, row.pay.id));
  return { reference, status: fresh!.status, invoiceId: fresh!.invoiceId };
}

// ---------- Sweep ----------

export async function sweepSubscriptions(now = new Date()) {
  await reconcileSubscriptionPayments(now);
  await createRenewals(now);
  // Due invoices are paid from the organization's earnings first (stage O6)
  await payDueFromBalance(now);
  await sendReminders(now);
  await pauseUnpaid(now);
}

async function reconcileSubscriptionPayments(now: Date) {
  const pending = await db
    .select()
    .from(subscriptionPayments)
    .where(
      and(
        eq(subscriptionPayments.status, "PENDING"),
        inArray(subscriptionPayments.providerCode, ["CHAPA", "MOCK", "ARIFPAY"]),
        lt(subscriptionPayments.createdAt, new Date(now.getTime() - 60_000)),
        gt(subscriptionPayments.createdAt, new Date(now.getTime() - 2 * DAY)),
      ),
    )
    .orderBy(asc(subscriptionPayments.createdAt))
    .limit(50);
  for (const p of pending) await reconcileOne(p);
}

async function createRenewals(now: Date) {
  const due = await db
    .select({ org: organizations, plan: subscriptionPlans })
    .from(organizations)
    .innerJoin(subscriptionPlans, eq(subscriptionPlans.id, organizations.planId))
    .where(
      and(
        eq(organizations.status, "APPROVED"),
        isNotNull(organizations.paidUntil),
        lte(organizations.paidUntil, new Date(now.getTime() + RENEW_BEFORE_DAYS * DAY)),
        sql`not exists (select 1 from ${subscriptionInvoices} i where i.organization_id = ${organizations.id} and i.period_start = ${organizations.paidUntil})`,
      ),
    )
    .limit(100);
  for (const { org, plan } of due) {
    const price = priceOf(org, plan)!;
    const start = org.paidUntil!;
    const [inv] = await db
      .insert(subscriptionInvoices)
      .values({
        organizationId: org.id,
        planName: plan.name,
        amountEtb: price,
        periodStart: start,
        periodEnd: addMonth(start),
        dueAt: start,
      })
      .onConflictDoNothing()
      .returning();
    if (!inv) continue;
    if (price === 0) await settleInvoice(inv.id, "PAID", "FREE", undefined, undefined, now);
    else await tellOwner(org, "org_invoice_ready", { amount: etb(price), date: start });
  }
}

async function sendReminders(now: Date) {
  for (const [stage, days] of REMINDER_DAYS.entries()) {
    const rows = await db
      .select({ inv: subscriptionInvoices, org: organizations })
      .from(subscriptionInvoices)
      .innerJoin(organizations, eq(organizations.id, subscriptionInvoices.organizationId))
      .where(
        and(
          eq(subscriptionInvoices.status, "OPEN"),
          eq(subscriptionInvoices.isFirst, false),
          eq(subscriptionInvoices.remindersSent, stage),
          lte(subscriptionInvoices.dueAt, new Date(now.getTime() - days * DAY)),
          eq(organizations.status, "APPROVED"),
          isNull(organizations.pausedAt),
        ),
      )
      .limit(100);
    for (const { inv, org } of rows) {
      // Claim this reminder; a second worker finds nothing to update
      const [claimed] = await db
        .update(subscriptionInvoices)
        .set({ remindersSent: stage + 1 })
        .where(and(eq(subscriptionInvoices.id, inv.id), eq(subscriptionInvoices.remindersSent, stage)))
        .returning({ id: subscriptionInvoices.id });
      if (!claimed) continue;
      // Only the reminder for the latest step is worth sending if the sweep fell behind
      const nextDays = REMINDER_DAYS[stage + 1];
      if (nextDays !== undefined && inv.dueAt.getTime() <= now.getTime() - nextDays * DAY) continue;
      const graceEnd = new Date(inv.dueAt.getTime() + GRACE_DAYS * DAY);
      await tellOwner(org, stage === 0 ? "org_invoice_due" : "org_invoice_overdue", {
        amount: etb(inv.amountEtb),
        date: graceEnd,
      });
    }
  }
}

async function pauseUnpaid(now: Date) {
  const rows = await db
    .selectDistinct({ org: organizations })
    .from(subscriptionInvoices)
    .innerJoin(organizations, eq(organizations.id, subscriptionInvoices.organizationId))
    .where(
      and(
        eq(subscriptionInvoices.status, "OPEN"),
        eq(subscriptionInvoices.isFirst, false),
        lte(subscriptionInvoices.dueAt, new Date(now.getTime() - GRACE_DAYS * DAY)),
        eq(organizations.status, "APPROVED"),
        isNull(organizations.pausedAt),
      ),
    )
    .limit(100);
  for (const { org } of rows) {
    const [paused] = await db
      .update(organizations)
      .set({ pausedAt: now })
      .where(and(eq(organizations.id, org.id), isNull(organizations.pausedAt)))
      .returning();
    if (paused) await tellOwner(paused, "org_subscription_paused");
  }
}

// ---------- The organization's balance (stage O6) ----------

/** What the organization has earned and not yet been paid out or spent on its subscription, in birr. */
export async function orgBalanceEtb(organizationId: string, tx: Tx | typeof db = db): Promise<number> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${earningEntries.amount}),0)::int` })
    .from(earningEntries)
    .where(and(eq(earningEntries.organizationId, organizationId), eq(earningEntries.currency, "ETB")));
  return row?.total ?? 0;
}

/** Sweep: invoices that are due are paid from the balance when it covers them; otherwise the owner pays. */
async function payDueFromBalance(now: Date) {
  const due = await db
    .select({
      id: subscriptionInvoices.id,
      organizationId: subscriptionInvoices.organizationId,
      amountEtb: subscriptionInvoices.amountEtb,
    })
    .from(subscriptionInvoices)
    .where(and(eq(subscriptionInvoices.status, "OPEN"), lte(subscriptionInvoices.dueAt, now)))
    .limit(200);
  for (const inv of due)
    if ((await orgBalanceEtb(inv.organizationId)) >= inv.amountEtb)
      await settleInvoice(inv.id, "PAID", "BALANCE", undefined, undefined, now);
}
