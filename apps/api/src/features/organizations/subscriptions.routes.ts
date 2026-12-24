// Organizations, stage O3: subscription routes. Admins make plans, pick one for each organization, and mark
// invoices paid (bank transfer) or waive them. The owner sees the invoices and pays them by checkout.
import {
  invoiceNoteSchema,
  orgSubscriptionSettingsSchema,
  subscriptionPlanSchema,
  type AdminInvoiceRow,
  type SubscriptionPlanDto,
} from "@healconnect/shared";
import { and, asc, count, desc, eq, lte, type SQL } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import { organizations, subscriptionInvoices, subscriptionPlans } from "../../db/schema";
import { audit } from "../../lib/audit";
import { conflict, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { requireAdmin } from "../../middleware/auth";
import { ctx, requireOrgStaff, requireOwner } from "./people.routes";
import {
  invoiceDto,
  setOrgPlan,
  settleInvoice,
  startInvoicePayment,
  subscriptionDto,
  verifyInvoicePayment,
} from "./subscriptions.service";

export const subscriptionsRouter = Router();

// ---------- Plans (admin) ----------

async function planDtos(): Promise<SubscriptionPlanDto[]> {
  const rows = await db
    .select({ p: subscriptionPlans, n: count(organizations.id) })
    .from(subscriptionPlans)
    .leftJoin(organizations, eq(organizations.planId, subscriptionPlans.id))
    .groupBy(subscriptionPlans.id)
    .orderBy(desc(subscriptionPlans.isActive), asc(subscriptionPlans.monthlyPriceEtb));
  return rows.map(({ p, n }) => ({
    id: p.id,
    name: p.name,
    monthlyPriceEtb: p.monthlyPriceEtb,
    memberLimit: p.memberLimit,
    isActive: p.isActive,
    organizationCount: n,
  }));
}

subscriptionsRouter.get(
  "/admin/subscription-plans",
  ...requireAdmin,
  ah(async (_req, res) => {
    res.json(await planDtos());
  }),
);

subscriptionsRouter.post(
  "/admin/subscription-plans",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(subscriptionPlanSchema, req.body);
    const [p] = await db
      .insert(subscriptionPlans)
      .values({
        name: input.name,
        monthlyPriceEtb: input.monthlyPriceEtb,
        memberLimit: input.memberLimit ?? null,
        isActive: input.isActive ?? true,
      })
      .returning();
    await audit(req, "subscription_plan.create", "subscription_plan", p!.id, input);
    res.status(201).json(await planDtos());
  }),
);

/** A new price applies to invoices made from now on; invoices already made keep their amount. */
subscriptionsRouter.put(
  "/admin/subscription-plans/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(subscriptionPlanSchema.partial(), req.body);
    const [p] = await db
      .update(subscriptionPlans)
      .set(input)
      .where(eq(subscriptionPlans.id, req.params.id!))
      .returning();
    if (!p) throw notFound();
    await audit(req, "subscription_plan.update", "subscription_plan", p.id, input);
    res.json(await planDtos());
  }),
);

// ---------- One organization's subscription (admin) ----------

async function orgOr404(id: string) {
  const [o] = await db.select().from(organizations).where(eq(organizations.id, id));
  if (!o) throw notFound();
  return o;
}

subscriptionsRouter.get(
  "/admin/organizations/:id/subscription",
  ...requireAdmin,
  ah(async (req, res) => {
    res.json(await subscriptionDto(await orgOr404(req.params.id!)));
  }),
);

subscriptionsRouter.put(
  "/admin/organizations/:id/subscription",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(orgSubscriptionSettingsSchema, req.body);
    const org = await setOrgPlan(req.params.id!, input.planId, input.customMonthlyPriceEtb);
    await audit(req, "organization.subscription_plan", "organization", org.id, input);
    res.json(await subscriptionDto(org));
  }),
);

// ---------- Invoices (admin) ----------

const INVOICE_TABS = ["open", "overdue", "paid", "waived", "all"] as const;

subscriptionsRouter.get(
  "/admin/subscription-invoices",
  ...requireAdmin,
  ah(async (req, res) => {
    const q = parse(
      z.object({
        status: z.enum(INVOICE_TABS).default("open"),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(20),
      }),
      req.query,
    );
    const now = new Date();
    const where: SQL | undefined =
      q.status === "open"
        ? eq(subscriptionInvoices.status, "OPEN")
        : q.status === "overdue"
          ? and(
              eq(subscriptionInvoices.status, "OPEN"),
              eq(subscriptionInvoices.isFirst, false),
              lte(subscriptionInvoices.dueAt, now),
            )
          : q.status === "paid"
            ? eq(subscriptionInvoices.status, "PAID")
            : q.status === "waived"
              ? eq(subscriptionInvoices.status, "WAIVED")
              : undefined;
    const [rows, [total]] = await Promise.all([
      db
        .select({ inv: subscriptionInvoices, orgName: organizations.name })
        .from(subscriptionInvoices)
        .innerJoin(organizations, eq(organizations.id, subscriptionInvoices.organizationId))
        .where(where)
        .orderBy(
          q.status === "open" || q.status === "overdue"
            ? asc(subscriptionInvoices.dueAt)
            : desc(subscriptionInvoices.createdAt),
        )
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      db.select({ n: count() }).from(subscriptionInvoices).where(where),
    ]);
    const items: AdminInvoiceRow[] = rows.map(({ inv, orgName }) => ({
      ...invoiceDto(inv, now),
      organization: { id: inv.organizationId, name: orgName },
    }));
    res.json({ items, total: total?.n ?? 0, page: q.page, pageSize: q.pageSize });
  }),
);

/** Paid outside the checkout (for example a bank transfer), or waived (for example a free first month). */
subscriptionsRouter.post(
  "/admin/subscription-invoices/:id/:action(mark-paid|waive)",
  ...requireAdmin,
  ah(async (req, res) => {
    const { note } = parse(invoiceNoteSchema, req.body);
    const action = req.params.action as "mark-paid" | "waive";
    const ok = await settleInvoice(
      req.params.id!,
      action === "waive" ? "WAIVED" : "PAID",
      "ADMIN",
      req.user!.id,
      note,
    );
    if (!ok) {
      const [exists] = await db
        .select({ id: subscriptionInvoices.id })
        .from(subscriptionInvoices)
        .where(eq(subscriptionInvoices.id, req.params.id!));
      if (!exists) throw notFound();
      throw conflict("This invoice is already settled", "INVOICE_SETTLED");
    }
    await audit(req, `subscription_invoice.${action}`, "subscription_invoice", req.params.id!, { note });
    const [inv] = await db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.id, req.params.id!));
    res.json(invoiceDto(inv!));
  }),
);

// ---------- The owner ----------

subscriptionsRouter.get(
  "/org/subscription",
  ...requireOrgStaff,
  ah(async (_req, res) => {
    const c = ctx(res);
    requireOwner(c);
    res.json(await subscriptionDto(c.org));
  }),
);

subscriptionsRouter.post(
  "/org/subscription/invoices/:id/pay",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const { provider } = parse(
      z.object({ provider: z.enum(["CHAPA", "ARIFPAY", "MOCK"]).optional() }),
      req.body ?? {},
    );
    res.json(await startInvoicePayment(c.org, req.params.id!, req.user!.id, provider));
  }),
);

subscriptionsRouter.get(
  "/org/subscription/payments/:reference",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    res.json(await verifyInvoicePayment(c.org, req.params.reference!));
  }),
);
