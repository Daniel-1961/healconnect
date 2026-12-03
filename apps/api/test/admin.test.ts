// Prompt 11 + 16: admin verification, management, payments, payouts, reviews, anonymity, audit, role checks.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  auditLogs,
  bookings,
  earningEntries,
  licenses,
  professionals,
  reviews,
  sessions,
  verificationRecords,
} from "../src/db/schema";
import { createClient, createProfessional, createStaff, request, resetDb } from "./helpers";

beforeEach(resetDb);

describe("verification queue (FR-10, FR-21)", () => {
  it("approves an application, makes it public, logs the decision and notifies", async () => {
    const admin = await createStaff("ADMIN");
    const { pro, user } = await createProfessional({ status: "PENDING_REVIEW" });
    const queue = await request()
      .get("/admin/professionals?status=PENDING_REVIEW")
      .set("Authorization", admin.auth)
      .expect(200);
    expect(queue.body.items.map((p: { id: string }) => p.id)).toContain(pro.id);
    const detail = await request()
      .get(`/admin/professionals/${pro.id}`)
      .set("Authorization", admin.auth)
      .expect(200);
    expect(detail.body.email).toBe(user.email);
    await request()
      .post(`/admin/professionals/${pro.id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    await request().get(`/professionals/${pro.slug}`).expect(200);
    const recs = await db
      .select()
      .from(verificationRecords)
      .where(eq(verificationRecords.professionalId, pro.id));
    expect(recs.map((r) => r.decision)).toContain("APPROVED");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, pro.id));
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining(["professional.view_application", "professional.approve"]),
    );
  });

  it("requires a reason to reject or ask for more info", async () => {
    const admin = await createStaff("ADMIN");
    const { pro } = await createProfessional({ status: "PENDING_REVIEW" });
    await request()
      .post(`/admin/professionals/${pro.id}/reject`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(400);
    await request()
      .post(`/admin/professionals/${pro.id}/request-info`)
      .set("Authorization", admin.auth)
      .send({ reason: "License photo is blurry" })
      .expect(200);
    const [p] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect(p!.status).toBe("NEEDS_INFO");
    expect(p!.rejectionReason).toBe("License photo is blurry");
  });

  it("applies pending type/license changes on approval", async () => {
    const admin = await createStaff("ADMIN");
    const { pro, auth } = await createProfessional({ type: "COUNSELOR" });
    await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { professionalType: "PSYCHIATRIST", license: { number: "NEW-77", issuedBy: "MoH" } } })
      .expect(200);
    const changes = await request()
      .get("/admin/professionals?changes=true")
      .set("Authorization", admin.auth)
      .expect(200);
    expect(changes.body.items[0].id).toBe(pro.id);
    await request()
      .post(`/admin/professionals/${pro.id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    const [p] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect(p!.type).toBe("PSYCHIATRIST");
    expect(p!.pendingChanges).toBeNull();
    const [l] = await db.select().from(licenses).where(eq(licenses.professionalId, pro.id));
    expect(l!.number).toBe("NEW-77");
  });

  it("deactivates a profile (hidden from search) and blocks delete when bookings exist", async () => {
    const admin = await createStaff("ADMIN");
    const { pro } = await createProfessional();
    await request()
      .patch(`/admin/professionals/${pro.id}`)
      .set("Authorization", admin.auth)
      .send({ isActive: false })
      .expect(200);
    expect((await request().get("/professionals")).body.total).toBe(0);
    const c = await createClient();
    await db
      .insert(bookings)
      .values({
        clientId: c.client.id,
        professionalId: pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: new Date(),
        endsAt: new Date(),
        status: "COMPLETED",
        price: 1,
      });
    await request().delete(`/admin/professionals/${pro.id}`).set("Authorization", admin.auth).expect(409);
  });
});

describe("roles", () => {
  it("only admins can use /admin; agents and clients cannot", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    const c = await createClient();
    await request().get("/admin/stats").set("Authorization", agent.auth).expect(403);
    await request().get("/admin/stats").set("Authorization", c.auth).expect(403);
    await request().get("/admin/stats").expect(401);
    const admin = await createStaff("ADMIN");
    const stats = await request().get("/admin/stats").set("Authorization", admin.auth).expect(200);
    expect(stats.body.daily).toHaveLength(14);
    // Only SUPER_ADMIN changes platform settings
    await request()
      .put("/admin/settings")
      .set("Authorization", admin.auth)
      .send({ commissionPercent: 10 })
      .expect(403);
    const sa = await createStaff("SUPER_ADMIN");
    await request()
      .put("/admin/settings")
      .set("Authorization", sa.auth)
      .send({ commissionPercent: 10 })
      .expect(200);
  });

  it("client list shows nicknames only (anonymity)", async () => {
    const admin = await createStaff("ADMIN");
    await createClient({ fullName: "Secret Real Name" });
    const res = await request().get("/admin/clients").set("Authorization", admin.auth).expect(200);
    const json = JSON.stringify(res.body);
    expect(json).not.toContain("Secret Real Name");
    expect(json).not.toMatch(/@test\.et|\+2519/);
    expect(res.body.items[0].nickname).toMatch(/^Nick/);
  });
});

describe("payments admin and payouts", () => {
  it("exports CSV and rejecting a payout returns the money to the balance", async () => {
    const admin = await createStaff("ADMIN");
    const csv = await request()
      .get("/admin/payments/export.csv")
      .set("Authorization", admin.auth)
      .expect(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text.split("\n")[0]).toBe(
      "reference,created_at,status,amount,refunded,currency,provider,method",
    );

    const { pro, auth } = await createProfessional();
    await db
      .insert(earningEntries)
      .values({ professionalId: pro.id, type: "ADJUSTMENT", amount: 1000, currency: "ETB" });
    const p = await request()
      .post("/pro/payouts")
      .set("Authorization", auth)
      .send({
        amountEtb: 800,
        method: "BANK",
        accountName: "X Y",
        accountNumber: "1000123456789",
        bankName: "CBE",
      })
      .expect(201);
    await request()
      .post(`/admin/payouts/${p.body.id}/mark-paid`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(400); // approve first
    await request()
      .post(`/admin/payouts/${p.body.id}/reject`)
      .set("Authorization", admin.auth)
      .send({ reason: "Wrong account" })
      .expect(200);
    expect((await request().get("/pro/earnings").set("Authorization", auth)).body.balance.ETB).toBe(1000);
  });
});

describe("reviews (FR-24)", () => {
  async function completedSession() {
    const c = await createClient();
    const pr = await createProfessional();
    await db
      .update(professionals)
      .set({ ratingAvg: 0, ratingCount: 0 })
      .where(eq(professionals.id, pr.pro.id));
    const [b] = await db
      .insert(bookings)
      .values({
        clientId: c.client.id,
        professionalId: pr.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: new Date(Date.now() - 7200_000),
        endsAt: new Date(Date.now() - 3600_000),
        status: "COMPLETED",
        price: 1000,
      })
      .returning();
    const [s] = await db
      .insert(sessions)
      .values({ bookingId: b!.id, roomName: `r-${b!.id}` })
      .returning();
    return { c, pr, b: b!, s: s! };
  }

  it("only completed sessions can be reviewed, once; moderation updates the rating", async () => {
    const admin = await createStaff("ADMIN");
    const { c, pr, b, s } = await completedSession();
    const stranger = await createClient();
    await request()
      .post("/reviews")
      .set("Authorization", stranger.auth)
      .send({ sessionId: s.id, rating: 5 })
      .expect(403);
    await db.update(bookings).set({ status: "CONFIRMED" }).where(eq(bookings.id, b.id));
    expect(
      (await request().post("/reviews").set("Authorization", c.auth).send({ sessionId: s.id, rating: 5 }))
        .body.error.code,
    ).toBe("NOT_COMPLETED");
    await db.update(bookings).set({ status: "COMPLETED" }).where(eq(bookings.id, b.id));
    expect((await request().get(`/bookings/${b.id}`).set("Authorization", c.auth)).body.reviewed).toBe(false);
    const r = await request()
      .post("/reviews")
      .set("Authorization", c.auth)
      .send({ sessionId: s.id, rating: 4, text: "Kind and clear", tags: ["good_listener"] })
      .expect(201);
    expect(r.body.status).toBe("PENDING");
    // The app hides the "rate" button once reviewed (found by the e2e test, Prompt 23)
    expect((await request().get(`/bookings/${b.id}`).set("Authorization", c.auth)).body.reviewed).toBe(true);
    expect(
      (await request().post("/reviews").set("Authorization", c.auth).send({ sessionId: s.id, rating: 5 }))
        .body.error.code,
    ).toBe("ALREADY_REVIEWED");
    // Not visible before moderation
    expect((await request().get(`/professionals/${pr.pro.slug}`)).body.latestReviews).toHaveLength(0);
    const queue = await request().get("/admin/reviews").set("Authorization", admin.auth).expect(200);
    expect(queue.body).toHaveLength(1);
    await request()
      .post(`/admin/reviews/${r.body.id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    const profile = await request().get(`/professionals/${pr.pro.slug}`).expect(200);
    expect(profile.body.rating).toBe(4);
    expect(profile.body.latestReviews[0].authorName).toBe(""); // anonymous by default
    expect(profile.body.reviewSummary.tags.good_listener).toBe(1);
  });

  it("professional can reply once; anyone logged in can report", async () => {
    const { c, pr, s } = await completedSession();
    const r = await request()
      .post("/reviews")
      .set("Authorization", c.auth)
      .send({ sessionId: s.id, rating: 5 })
      .expect(201);
    await db.update(reviews).set({ status: "APPROVED" }).where(eq(reviews.id, r.body.id));
    await request()
      .post(`/pro/reviews/${r.body.id}/reply`)
      .set("Authorization", pr.auth)
      .send({ reply: "Thank you for trusting me." })
      .expect(200);
    await request()
      .post(`/pro/reviews/${r.body.id}/reply`)
      .set("Authorization", pr.auth)
      .send({ reply: "Again" })
      .expect(400);
    await request()
      .post(`/reviews/${r.body.id}/report`)
      .set("Authorization", c.auth)
      .send({ reason: "Contains personal info" })
      .expect(201);
  });
});
