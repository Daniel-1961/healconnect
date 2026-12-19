// Organizations, stages O6 and O7: the organization is paid for its sessions, pays its subscription from its
// balance, requests payouts and collects its own ratings; members with upcoming sessions cannot leave, and a
// suspension can cancel the organization's upcoming sessions with a full refund.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  earningEntries,
  organizationMembers,
  organizations,
  paymentTransactions,
  professionals,
  reviews,
  sessions,
  subscriptionInvoices,
} from "../src/db/schema";
import { completeBooking } from "../src/features/booking/booking.service";
import { sweepSubscriptions } from "../src/features/organizations/subscriptions.service";
import { createClient, createProfessional, createStaff, request, resetDb } from "./helpers";
import { SLUG, bookAndPay, liveOrg } from "./org-helpers";

beforeEach(resetDb);

const DAY = 86400_000;

/** A paid, confirmed and completed organization session. */
async function completedOrgSession(owner: { auth: string }, time = "10:00") {
  const c = await createClient();
  const b = await bookAndPay(c.auth, time);
  await request().post(`/org/bookings/${b.id}/confirm`).set("Authorization", owner.auth).expect(200);
  expect(await completeBooking(b.id, { endedEarly: true })).toBe(true);
  const [s] = await db.select().from(sessions).where(eq(sessions.bookingId, b.id));
  const sessionId =
    s?.id ??
    (
      await db
        .insert(sessions)
        .values({ bookingId: b.id, roomName: `r-${b.id}` })
        .returning()
    )[0]!.id;
  const [row] = await db.select().from(bookings).where(eq(bookings.id, b.id));
  return { c, b: row!, sessionId };
}

const ledger = (orgId: string) =>
  db.select().from(earningEntries).where(eq(earningEntries.organizationId, orgId));

async function setAccount(auth: string) {
  await request()
    .put("/org/payout-account")
    .set("Authorization", auth)
    .send({ method: "BANK", accountName: "Tena Group PLC", accountNumber: "1000123456789", bankName: "CBE" })
    .expect(200);
}

describe("the organization's earnings (O6)", () => {
  it("a completed session is credited to the organization; the member's own balance stays empty", async () => {
    const { owner, org, members } = await liveOrg(1);
    const { b } = await completedOrgSession(owner);
    const share = Math.round(900 * (1 - b.commissionPercent / 100));
    const earnings = await request().get("/org/earnings").set("Authorization", owner.auth).expect(200);
    expect(earnings.body.balanceEtb).toBe(share);
    expect(earnings.body.ledger[0]).toMatchObject({ type: "SESSION_EARNING", amount: share });
    // The member is paid by the organization, not by HealConnect
    const mine = await request().get("/pro/earnings").set("Authorization", members[0]!.auth).expect(200);
    expect(mine.body.balance.ETB ?? 0).toBe(0);
    const orgSessions = await request()
      .get("/pro/org-sessions")
      .set("Authorization", members[0]!.auth)
      .expect(200);
    expect(orgSessions.body).toHaveLength(1);
    expect(orgSessions.body[0]).toMatchObject({ organization: "Tena Group", status: "COMPLETED" });
    expect((await ledger(org.id)).every((l) => l.professionalId === null)).toBe(true);
  });

  it("only the owner sees the earnings and asks for payouts", async () => {
    const { owner, org, members } = await liveOrg(1);
    expect([403, 404]).toContain(
      (await request().get("/org/earnings").set("Authorization", members[0]!.auth)).status,
    );
    const manager = await createProfessional();
    const { organizationStaff } = await import("../src/db/schema");
    await db
      .insert(organizationStaff)
      .values({ organizationId: org.id, userId: manager.user.id, role: "MANAGER" });
    await request().get("/org/earnings").set("Authorization", manager.auth).expect(403);
    await request()
      .post("/org/payouts")
      .set("Authorization", manager.auth)
      .send({ amountEtb: 500 })
      .expect(403);
    await request().get("/org/earnings").set("Authorization", owner.auth).expect(200);
  });

  it("payouts: needs an account and enough balance; a rejected payout returns the money", async () => {
    const admin = await createStaff("ADMIN");
    const { owner, org } = await liveOrg(1);
    await db
      .insert(earningEntries)
      .values({ organizationId: org.id, type: "ADJUSTMENT", amount: 1000, currency: "ETB" });
    expect(
      (await request().post("/org/payouts").set("Authorization", owner.auth).send({ amountEtb: 600 })).body
        .error.code,
    ).toBe("NO_PAYOUT_ACCOUNT");
    await setAccount(owner.auth);
    expect(
      (await request().post("/org/payouts").set("Authorization", owner.auth).send({ amountEtb: 5000 })).body
        .error.code,
    ).toBe("INSUFFICIENT_BALANCE");
    const p = await request()
      .post("/org/payouts")
      .set("Authorization", owner.auth)
      .send({ amountEtb: 600 })
      .expect(201);
    expect((await request().get("/org/earnings").set("Authorization", owner.auth)).body.balanceEtb).toBe(400);
    const list = await request().get("/admin/payouts").set("Authorization", admin.auth).expect(200);
    const items = (list.body.items ?? list.body) as { id: string; payeeKind: string; professional: string }[];
    expect(items.find((x) => x.id === p.body.id)).toMatchObject({
      payeeKind: "ORGANIZATION",
      professional: "Tena Group",
    });
    await request()
      .post(`/admin/payouts/${p.body.id}/reject`)
      .set("Authorization", admin.auth)
      .send({ reason: "Wrong account" })
      .expect(200);
    expect((await request().get("/org/earnings").set("Authorization", owner.auth)).body.balanceEtb).toBe(
      1000,
    );
  });

  it("a refund after completion is taken back from the organization", async () => {
    const admin = await createStaff("ADMIN");
    const { owner, org } = await liveOrg(1);
    const { b } = await completedOrgSession(owner);
    const before = (await ledger(org.id)).reduce((a, l) => a + l.amount, 0);
    expect(before).toBeGreaterThan(0);
    const [tx] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.bookingId, b.id));
    await request()
      .post(`/admin/payments/${tx!.id}/refund`)
      .set("Authorization", admin.auth)
      .send({ amount: 900, reason: "Session did not happen" })
      .expect(200);
    const after = (await ledger(org.id)).reduce((a, l) => a + l.amount, 0);
    expect(after).toBe(0);
  });

  it("an open invoice is paid from the balance by the owner, or by the sweep when it is due", async () => {
    const { owner, org } = await liveOrg(1);
    await db
      .insert(earningEntries)
      .values({ organizationId: org.id, type: "ADJUSTMENT", amount: 2500, currency: "ETB" });
    const [inv] = await db
      .insert(subscriptionInvoices)
      .values({
        organizationId: org.id,
        planName: "Standard",
        amountEtb: 1500,
        dueAt: new Date(Date.now() + 5 * DAY),
      })
      .returning();
    await request()
      .post(`/org/subscription/invoices/${inv!.id}/pay-from-balance`)
      .set("Authorization", owner.auth)
      .expect(200);
    const [paid] = await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, inv!.id));
    expect(paid).toMatchObject({ status: "PAID", paidVia: "BALANCE" });
    expect((await request().get("/org/earnings").set("Authorization", owner.auth)).body.balanceEtb).toBe(
      1000,
    );
    expect(
      (
        await request()
          .post(`/org/subscription/invoices/${inv!.id}/pay-from-balance`)
          .set("Authorization", owner.auth)
      ).body.error.code,
    ).toBe("INVOICE_SETTLED");

    // Not enough for the next one: the sweep leaves it open; with enough, the sweep pays it
    const [next] = await db
      .insert(subscriptionInvoices)
      .values({
        organizationId: org.id,
        planName: "Standard",
        amountEtb: 1500,
        dueAt: new Date(Date.now() - 60_000),
        periodStart: new Date(Date.now() + 40 * DAY),
        periodEnd: new Date(Date.now() + 70 * DAY),
      })
      .returning();
    await sweepSubscriptions(new Date());
    expect(
      (await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, next!.id)))[0]!.status,
    ).toBe("OPEN");
    await db
      .insert(earningEntries)
      .values({ organizationId: org.id, type: "ADJUSTMENT", amount: 1000, currency: "ETB" });
    await sweepSubscriptions(new Date());
    expect(
      (await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, next!.id)))[0]!.status,
    ).toBe("PAID");
    expect((await request().get("/org/earnings").set("Authorization", owner.auth)).body.balanceEtb).toBe(500);
  });
});

describe("organization reviews (O6)", () => {
  it("the client rates the organization; the member's own rating is untouched; staff reply once", async () => {
    const admin = await createStaff("ADMIN");
    const { owner, members } = await liveOrg(1);
    const { c, sessionId } = await completedOrgSession(owner);
    const r = await request()
      .post("/reviews")
      .set("Authorization", c.auth)
      .send({ sessionId, rating: 4, text: "Kind and quick", tags: ["good_listener"] })
      .expect(201);
    // Pending reviews are visible to the staff only
    expect((await request().get(`/organizations/${SLUG}/reviews`).expect(200)).body.items).toHaveLength(0);
    const staffList = await request().get("/org/reviews").set("Authorization", owner.auth).expect(200);
    expect(staffList.body[0]).toMatchObject({ status: "PENDING", rating: 4 });

    const queue = await request().get("/admin/reviews").set("Authorization", admin.auth).expect(200);
    expect(queue.body[0]).toMatchObject({ organization: "Tena Group" });
    await request()
      .post(`/admin/reviews/${r.body.id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);

    const page = await request().get(`/organizations/${SLUG}`).expect(200);
    expect(page.body.reviewSummary).toMatchObject({ average: 4, count: 1 });
    expect(page.body.latestReviews).toHaveLength(1);
    const card = await request().get("/organizations").expect(200);
    expect(card.body.items[0]).toMatchObject({ ratingAvg: 4, ratingCount: 1 });
    expect((await request().get(`/organizations/${SLUG}/reviews`).expect(200)).body.items).toHaveLength(1);

    const [member] = await db.select().from(professionals).where(eq(professionals.id, members[0]!.pro.id));
    expect(member!).toMatchObject({ ratingCount: 3, ratingAvg: 4.5 }); // unchanged from the test setup
    expect(
      (await request().get("/pro/reviews").set("Authorization", members[0]!.auth).expect(200)).body,
    ).toHaveLength(0);

    await request()
      .post(`/org/reviews/${r.body.id}/reply`)
      .set("Authorization", owner.auth)
      .send({ reply: "Thank you for trusting us." })
      .expect(200);
    await request()
      .post(`/org/reviews/${r.body.id}/reply`)
      .set("Authorization", owner.auth)
      .send({ reply: "Again" })
      .expect(400);
    const notStaff = await request()
      .post(`/org/reviews/${r.body.id}/reply`)
      .set("Authorization", members[0]!.auth)
      .send({ reply: "Not staff" });
    expect([403, 404]).toContain(notStaff.status);
    const [row] = await db.select().from(reviews).where(eq(reviews.id, r.body.id));
    expect(row!.reply).toBe("Thank you for trusting us.");
  });
});

describe("members with upcoming sessions (O7)", () => {
  it("cannot leave or be removed until their sessions are given to someone else", async () => {
    const { owner, org, members } = await liveOrg(2);
    const c = await createClient();
    const b = await bookAndPay(c.auth, "10:00");
    const heldBy = members.find((m) => m.pro.id === b.professionalId)!;
    const other = members.find((m) => m.pro.id !== b.professionalId)!;
    await request().post(`/org/bookings/${b.id}/confirm`).set("Authorization", owner.auth).expect(200);
    const [membership] = await db
      .select()
      .from(organizationMembers)
      .where(
        and(
          eq(organizationMembers.organizationId, org.id),
          eq(organizationMembers.professionalId, heldBy.pro.id),
        ),
      );

    const leave = await request()
      .post(`/pro/organizations/${membership!.id}/leave`)
      .set("Authorization", heldBy.auth)
      .expect(409);
    expect(leave.body.error).toMatchObject({ code: "MEMBER_HAS_SESSIONS" });
    const remove = await request()
      .delete(`/org/members/${membership!.id}`)
      .set("Authorization", owner.auth)
      .expect(409);
    expect(remove.body.error.code).toBe("MEMBER_HAS_SESSIONS");

    await request()
      .post(`/org/bookings/${b.id}/reassign`)
      .set("Authorization", owner.auth)
      .send({ professionalId: other.pro.id })
      .expect(200);
    await request().delete(`/org/members/${membership!.id}`).set("Authorization", owner.auth).expect(204);
  });
});

describe("suspending an organization with booked sessions (O7)", () => {
  it("keeps the sessions by default, or cancels them with a full refund when the admin asks", async () => {
    const admin = await createStaff("ADMIN");
    const { org } = await liveOrg(2);
    const c = await createClient();
    const b1 = await bookAndPay(c.auth, "10:00");
    const detail = await request()
      .get(`/admin/organizations/${org.id}`)
      .set("Authorization", admin.auth)
      .expect(200);
    expect(detail.body.upcomingSessions).toBeGreaterThanOrEqual(0);

    const kept = await request()
      .post(`/admin/organizations/${org.id}/suspend`)
      .set("Authorization", admin.auth)
      .send({ reason: "Licence check" })
      .expect(200);
    expect(kept.body.cancelled ?? 0).toBe(0);
    expect((await db.select().from(bookings).where(eq(bookings.id, b1.id)))[0]!.status).not.toMatch(
      /CANCELLED|REFUNDED/,
    );

    await request()
      .post(`/admin/organizations/${org.id}/reactivate`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    await request()
      .post(`/org/bookings/${b1.id}/confirm`)
      .set("Authorization", await ownerAuth(org.id))
      .expect(200);
    const cut = await request()
      .post(`/admin/organizations/${org.id}/suspend`)
      .set("Authorization", admin.auth)
      .send({ reason: "Licence check", cancelUpcoming: true })
      .expect(200);
    expect(cut.body.cancelled).toBe(1);
    const [after] = await db.select().from(bookings).where(eq(bookings.id, b1.id));
    expect(after!.status).toMatch(/CANCELLED|REFUNDED/);
  });
});

describe("document suggestions (O7)", () => {
  it("are empty until a super admin lists them, then shown to applicants", async () => {
    const pro = await createProfessional();
    expect(
      (await request().get("/org/document-suggestions").set("Authorization", pro.auth).expect(200)).body
        .items,
    ).toEqual([]);
    const sa = await createStaff("SUPER_ADMIN");
    await request()
      .put("/admin/settings")
      .set("Authorization", sa.auth)
      .send({ orgDocumentSuggestions: ["Trade licence", "Clinic registration"] })
      .expect(200);
    expect(
      (await request().get("/admin/settings").set("Authorization", sa.auth)).body.orgDocumentSuggestions,
    ).toEqual(["Trade licence", "Clinic registration"]);
    expect(
      (await request().get("/org/document-suggestions").set("Authorization", pro.auth)).body.items,
    ).toHaveLength(2);
  });
});

/** The owner's login, found from the organization (liveOrg returns it, but this keeps the suspend test short). */
async function ownerAuth(orgId: string) {
  const { signAccessToken } = await import("../src/lib/jwt");
  const [o] = await db.select().from(organizations).where(eq(organizations.id, orgId));
  const [p] = await db.select().from(professionals).where(eq(professionals.id, o!.ownerProfessionalId));
  return `Bearer ${signAccessToken({ sub: p!.userId, role: "PROFESSIONAL", pid: p!.id })}`;
}
