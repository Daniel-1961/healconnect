// Organizations, stage O3: plans, invoices, checkout, reminders, pause after the grace period.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  notifications,
  organizationStaff,
  organizations,
  subscriptionInvoices,
  users,
} from "../src/db/schema";
import { addMonth, DAY, sweepSubscriptions } from "../src/features/organizations/subscriptions.service";
import { createClient, createProfessional, createStaff, request, resetDb } from "./helpers";

beforeEach(resetDb);

async function makeOrg(status: "APPROVED" | "PENDING_REVIEW" = "APPROVED") {
  const owner = await createProfessional();
  const [org] = await db
    .insert(organizations)
    .values({ slug: `org-${owner.pro.slug}`, name: "Tena Group", ownerProfessionalId: owner.pro.id, status })
    .returning();
  await db
    .insert(organizationStaff)
    .values({ organizationId: org!.id, userId: owner.user.id, role: "OWNER" });
  return { owner, org: org! };
}

async function makePlan(admin: { auth: string }, body: Record<string, unknown> = {}) {
  const r = await request()
    .post("/admin/subscription-plans")
    .set("Authorization", admin.auth)
    .send({ name: "Standard", monthlyPriceEtb: 1500, ...body })
    .expect(201);
  return r.body.find((p: { name: string }) => p.name === (body.name ?? "Standard")) as { id: string };
}

const events = async (userId: string, event: string) =>
  db
    .select()
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.event, event)));

/** Pay an invoice through the development checkout, the way the web app does. */
async function payByCheckout(auth: string, invoiceId: string, outcome = "SUCCESSFUL") {
  const start = await request()
    .post(`/org/subscription/invoices/${invoiceId}/pay`)
    .set("Authorization", auth)
    .send({ provider: "MOCK" })
    .expect(200);
  expect(start.body.checkoutUrl).toContain("/pay/mock");
  expect(decodeURIComponent(start.body.checkoutUrl)).toContain("/org/subscription?ref=");
  await request()
    .post("/payments/mock/complete")
    .send({ reference: start.body.reference, outcome })
    .expect(200);
  return start.body.reference as string;
}

describe("subscription plans (O3)", () => {
  it("only admins make and change plans", async () => {
    const admin = await createStaff();
    const plan = await makePlan(admin, { memberLimit: 5 });
    const list = await request()
      .get("/admin/subscription-plans")
      .set("Authorization", admin.auth)
      .expect(200);
    expect(list.body[0]).toMatchObject({
      name: "Standard",
      monthlyPriceEtb: 1500,
      memberLimit: 5,
      isActive: true,
    });
    await request()
      .put(`/admin/subscription-plans/${plan.id}`)
      .set("Authorization", admin.auth)
      .send({ isActive: false })
      .expect(200);
    const pro = await createProfessional();
    await request().get("/admin/subscription-plans").set("Authorization", pro.auth).expect(403);
    const agent = await createStaff("SUPPORT_AGENT");
    await request().get("/admin/subscription-plans").set("Authorization", agent.auth).expect(403);
  });
});

describe("first month (O3)", () => {
  it("picking a plan makes the first invoice; paying it starts the month and tells the owner", async () => {
    const admin = await createStaff();
    const plan = await makePlan(admin);
    const { owner, org } = await makeOrg();

    const before = await request().get("/org/subscription").set("Authorization", owner.auth).expect(200);
    expect(before.body).toMatchObject({ state: "NO_PLAN", invoices: [] });

    const set = await request()
      .put(`/admin/organizations/${org.id}/subscription`)
      .set("Authorization", admin.auth)
      .send({ planId: plan.id, customMonthlyPriceEtb: 1200 })
      .expect(200);
    expect(set.body).toMatchObject({ state: "FIRST_PAYMENT_DUE", priceEtb: 1200 });
    expect(set.body.invoices).toHaveLength(1);
    expect(set.body.invoices[0]).toMatchObject({
      amountEtb: 1200,
      status: "OPEN",
      isFirst: true,
      overdue: false,
    });
    expect(await events(owner.user.id, "org_invoice_ready")).toHaveLength(1);
    // Setting it again does not make a second invoice
    await request()
      .put(`/admin/organizations/${org.id}/subscription`)
      .set("Authorization", admin.auth)
      .send({ planId: plan.id, customMonthlyPriceEtb: 1000 })
      .expect(200);
    const sub = await request().get("/org/subscription").set("Authorization", owner.auth).expect(200);
    expect(sub.body.invoices).toHaveLength(1);
    expect(sub.body.invoices[0].amountEtb).toBe(1000); // re-priced: nobody was paying it yet

    // A failed checkout changes nothing; a successful one pays the month
    await payByCheckout(owner.auth, sub.body.invoices[0].id, "FAILED");
    expect((await request().get("/org/subscription").set("Authorization", owner.auth)).body.state).toBe(
      "FIRST_PAYMENT_DUE",
    );
    const ref = await payByCheckout(owner.auth, sub.body.invoices[0].id);
    const check = await request()
      .get(`/org/subscription/payments/${ref}`)
      .set("Authorization", owner.auth)
      .expect(200);
    expect(check.body.status).toBe("SUCCESSFUL");
    const after = await request().get("/org/subscription").set("Authorization", owner.auth).expect(200);
    expect(after.body.state).toBe("ACTIVE");
    expect(after.body.invoices[0]).toMatchObject({ status: "PAID", paidVia: "CHECKOUT" });
    const start = new Date(after.body.invoices[0].periodStart);
    expect(Math.abs(start.getTime() - Date.now())).toBeLessThan(60_000);
    expect(after.body.paidUntil).toBe(addMonth(start).toISOString());
    expect(await events(owner.user.id, "org_invoice_paid")).toHaveLength(1);
    // Paying again is refused
    await request()
      .post(`/org/subscription/invoices/${after.body.invoices[0].id}/pay`)
      .set("Authorization", owner.auth)
      .send({ provider: "MOCK" })
      .expect(400);
    const area = await request().get("/org").set("Authorization", owner.auth).expect(200);
    expect(area.body.subscription.state).toBe("ACTIVE");
  });

  it("a plan picked before approval invoices on approval; a free plan needs no payment", async () => {
    const admin = await createStaff();
    const plan = await makePlan(admin);
    const { org } = await makeOrg("PENDING_REVIEW");
    const set = await request()
      .put(`/admin/organizations/${org.id}/subscription`)
      .set("Authorization", admin.auth)
      .send({ planId: plan.id })
      .expect(200);
    expect(set.body.invoices).toEqual([]);
    await request()
      .post(`/admin/organizations/${org.id}/approve`)
      .set("Authorization", admin.auth)
      .expect(200);
    const after = await request()
      .get(`/admin/organizations/${org.id}/subscription`)
      .set("Authorization", admin.auth)
      .expect(200);
    expect(after.body.invoices).toHaveLength(1);

    const free = await makePlan(admin, { name: "Pilot", monthlyPriceEtb: 0 });
    const other = await makeOrg();
    const r = await request()
      .put(`/admin/organizations/${other.org.id}/subscription`)
      .set("Authorization", admin.auth)
      .send({ planId: free.id })
      .expect(200);
    expect(r.body.state).toBe("ACTIVE");
    expect(r.body.invoices[0]).toMatchObject({ status: "PAID", paidVia: "FREE", amountEtb: 0 });
  });

  it("only the owner sees and pays the subscription", async () => {
    const { org } = await makeOrg();
    const [m] = await db.insert(users).values({ role: "ORG_MANAGER", email: "m@example.org" }).returning();
    await db.insert(organizationStaff).values({ organizationId: org.id, userId: m!.id, role: "MANAGER" });
    const { signAccessToken } = await import("../src/lib/jwt");
    const auth = `Bearer ${signAccessToken({ sub: m!.id, role: "ORG_MANAGER" })}`;
    const r = await request().get("/org/subscription").set("Authorization", auth).expect(403);
    expect(r.body.error.code).toBe("ORG_OWNER_ONLY");
    const c = await createClient();
    await request().get("/org/subscription").set("Authorization", c.auth).expect(403);
  });
});

describe("renewals, reminders and pause (O3)", () => {
  async function paidOrg() {
    const admin = await createStaff();
    const plan = await makePlan(admin);
    const o = await makeOrg();
    await request()
      .put(`/admin/organizations/${o.org.id}/subscription`)
      .set("Authorization", admin.auth)
      .send({ planId: plan.id })
      .expect(200);
    const [first] = await db
      .select()
      .from(subscriptionInvoices)
      .where(eq(subscriptionInvoices.organizationId, o.org.id));
    await request()
      .post(`/admin/subscription-invoices/${first!.id}/waive`)
      .set("Authorization", admin.auth)
      .send({ note: "Free first month" })
      .expect(200);
    const again = await request()
      .post(`/admin/subscription-invoices/${first!.id}/mark-paid`)
      .set("Authorization", admin.auth)
      .send({ note: "Bank ref 123" })
      .expect(409);
    expect(again.body.error.code).toBe("INVOICE_SETTLED");
    const [org] = await db.select().from(organizations).where(eq(organizations.id, o.org.id));
    return { ...o, admin, paidUntil: org!.paidUntil! };
  }

  it("makes the next invoice a week before, reminds, pauses after the grace period, and un-pauses on payment", async () => {
    const { owner, org, admin, paidUntil } = await paidOrg();
    const at = (days: number) => new Date(paidUntil.getTime() + days * DAY);

    // 8 days before the end: nothing yet
    await sweepSubscriptions(at(-8));
    expect(
      await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.status, "OPEN")),
    ).toHaveLength(0);
    // 7 days before: the next month's invoice, once
    await sweepSubscriptions(at(-7));
    await sweepSubscriptions(at(-6));
    const open = await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.status, "OPEN"));
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ isFirst: false, amountEtb: 1500 });
    expect(open[0]!.periodStart!.toISOString()).toBe(paidUntil.toISOString());
    expect(open[0]!.dueAt.toISOString()).toBe(paidUntil.toISOString());
    expect(await events(owner.user.id, "org_invoice_ready")).toHaveLength(2); // first month and this one

    // Due day, +3 days, +6 days: one reminder each, never twice
    await sweepSubscriptions(at(0));
    await sweepSubscriptions(at(0.5));
    expect(await events(owner.user.id, "org_invoice_due")).toHaveLength(1);
    await sweepSubscriptions(at(3));
    await sweepSubscriptions(at(6));
    expect(await events(owner.user.id, "org_invoice_overdue")).toHaveLength(2);

    // Day 7: paused, once
    await sweepSubscriptions(at(7));
    await sweepSubscriptions(at(7.5));
    expect(await events(owner.user.id, "org_subscription_paused")).toHaveLength(1);
    const sub = await request().get("/org/subscription").set("Authorization", owner.auth).expect(200);
    expect(sub.body.state).toBe("PAUSED");

    // Paying un-pauses and extends by one month
    await payByCheckout(owner.auth, open[0]!.id);
    const [o] = await db.select().from(organizations).where(eq(organizations.id, org.id));
    expect(o!.pausedAt).toBeNull();
    expect(o!.paidUntil!.toISOString()).toBe(addMonth(paidUntil).toISOString());
    const admins = await request()
      .get("/admin/subscription-invoices?status=paid")
      .set("Authorization", admin.auth)
      .expect(200);
    expect(admins.body.total).toBe(1);
  });

  it("a plan's member limit counts open invitations", async () => {
    const admin = await createStaff();
    const plan = await makePlan(admin, { name: "Small", memberLimit: 1 });
    const { owner, org } = await makeOrg();
    await request()
      .put(`/admin/organizations/${org.id}/subscription`)
      .set("Authorization", admin.auth)
      .send({ planId: plan.id })
      .expect(200);
    const a = await createProfessional();
    const b = await createProfessional();
    await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: a.user.email })
      .expect(201);
    const r = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: b.user.email })
      .expect(409);
    expect(r.body.error.code).toBe("PLAN_MEMBER_LIMIT");
  });
});
