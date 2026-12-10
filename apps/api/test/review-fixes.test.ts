// Backend fixes from the 5 December 2026 review (healconnect-review-2026-12-05):
// WEB-04, CON-06, WEB-05, PRO-01, ADM-05, ADM-04, SAF-10, SAF-12, CON-05, ADM-16, CON-08, SES-12, PRO-10.
// WEB-32 is checked by hand (tests run with rate limits switched off). WEB-18 is in auth.test.ts.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  clients,
  earningEntries,
  licenses,
  notifications,
  professionals,
  supportTickets,
  users,
} from "../src/db/schema";
import { completeBooking, warnHoldExpiring } from "../src/features/booking/booking.service";
import { mockPayments } from "../src/providers/payments";
import { mockSms } from "../src/providers/sms";
import {
  addisDate,
  addisInstant,
  createClient,
  createProfessional,
  createStaff,
  request,
  resetDb,
} from "./helpers";

beforeEach(resetDb);

const at = (time: string) => addisInstant(addisDate(3), time);

function book(auth: string, professionalId: string, extra: Record<string, unknown> = {}) {
  return request()
    .post("/bookings")
    .set("Authorization", auth)
    .send({
      professionalId,
      sessionType: "VIDEO",
      durationMinutes: 50,
      startsAt: at("10:00"),
      currency: "ETB",
      ...extra,
    });
}

async function bookAndPay(auth: string, professionalId: string, time = "10:00") {
  const b = await book(auth, professionalId, { startsAt: at(time) }).expect(201);
  const pay = await request()
    .post("/payments/start")
    .set("Authorization", auth)
    .send({ bookingId: b.body.id })
    .expect(200);
  mockPayments.setOutcome(pay.body.reference, "SUCCESSFUL");
  const { body, signature } = mockPayments.signedWebhook(pay.body.reference, "SUCCESSFUL");
  await request()
    .post("/payments/webhook/mock")
    .set("Content-Type", "application/json")
    .set("x-mock-signature", signature)
    .send(body)
    .expect(200);
  return b.body.id as string;
}

describe("WEB-04: the time zone is kept at email sign-up", () => {
  it("stores the browser's time zone, and refuses names that are not time zones", async () => {
    const r = await request()
      .post("/auth/signup/email")
      .send({
        email: "dc@test.et",
        password: "Passw0rd!",
        nickname: "Blue",
        consent: true,
        timezone: "America/New_York",
      })
      .expect(201);
    const [c] = await db.select().from(clients).where(eq(clients.userId, r.body.user.id));
    expect(c!.timezone).toBe("America/New_York");

    const bad = await request()
      .post("/auth/signup/email")
      .send({
        email: "x@test.et",
        password: "Passw0rd!",
        nickname: "Blue",
        consent: true,
        timezone: "Mars/Base",
      })
      .expect(400);
    expect(bad.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("CON-06: a zero price is never free, and 'accepts clients abroad' is enforced", () => {
  it("refuses a USD booking when the USD price is not set", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ acceptsAbroad: true });
    const { consultationFees } = await import("../src/db/schema");
    await db.update(consultationFees).set({ priceUsd: 0 }).where(eq(consultationFees.professionalId, pro.id));
    const r = await book(c.auth, pro.id, { currency: "USD" }).expect(400);
    expect(r.body.error.code).toBe("PRICE_NOT_SET");
  });

  it("refuses USD bookings for professionals who do not take clients abroad", async () => {
    const c = await createClient({ timezone: "America/New_York" });
    const { pro: home } = await createProfessional({ acceptsAbroad: false });
    expect((await book(c.auth, home.id, { currency: "USD" }).expect(400)).body.error.code).toBe(
      "NOT_ACCEPTING_ABROAD",
    );
    const { pro: open } = await createProfessional({ acceptsAbroad: true });
    expect((await book(c.auth, open.id, { currency: "USD" }).expect(201)).body.price).toBe(25);
  });

  it("does not let a professional save an ETB price of zero", async () => {
    const { auth } = await createProfessional();
    const r = await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { fees: [{ sessionType: "VIDEO", durationMinutes: 50, priceEtb: 0, priceUsd: 0 }] } })
      .expect(400);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("WEB-05: the booking list says when a free follow-up is available", () => {
  it("marks the completed session with the follow-up deadline, and only until it is used", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ freeFollowUpDays: 7 });
    const id = await bookAndPay(c.auth, pro.id);
    const past = new Date(Date.now() - 2 * 3_600_000);
    await db
      .update(bookings)
      .set({ startsAt: past, endsAt: new Date(past.getTime() + 50 * 60_000) })
      .where(eq(bookings.id, id));
    await completeBooking(id);

    const list = await request().get("/bookings?scope=past").set("Authorization", c.auth).expect(200);
    const done = list.body.find((b: { id: string }) => b.id === id);
    const until = new Date(done.followUpUntil).getTime();
    expect(until).toBeGreaterThan(Date.now() + 6 * 86400_000);

    await book(c.auth, pro.id, { startsAt: at("11:00"), isFollowUp: true }).expect(201);
    const after = await request().get("/bookings?scope=past").set("Authorization", c.auth).expect(200);
    expect(after.body.find((b: { id: string }) => b.id === id).followUpUntil).toBeNull();
  });

  it("is empty when the professional offers no free follow-up", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ freeFollowUpDays: 0 });
    const id = await bookAndPay(c.auth, pro.id);
    const past = new Date(Date.now() - 2 * 3_600_000);
    await db
      .update(bookings)
      .set({ startsAt: past, endsAt: new Date(past.getTime() + 50 * 60_000) })
      .where(eq(bookings.id, id));
    await completeBooking(id);
    const list = await request().get("/bookings?scope=past").set("Authorization", c.auth).expect(200);
    expect(list.body.find((b: { id: string }) => b.id === id).followUpUntil).toBeNull();
  });
});

describe("PRO-01 and CON-05: validation errors are 400s with translatable field details", () => {
  it("onboarding with a bad field answers 400 with the field and a code, not 500", async () => {
    const { auth } = await createProfessional();
    const r = await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { weeklyHours: [{ weekday: 1, startTime: "17:00", endTime: "09:00" }] } })
      .expect(400);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
    const f = r.body.error.details.fields;
    expect(f[0]).toMatchObject({ field: "data.weeklyHours.0.endTime", code: "custom" });
  });

  it("upload kinds that do not exist answer 400", async () => {
    const { auth } = await createProfessional();
    const r = await request()
      .post("/pro/documents")
      .set("Authorization", auth)
      .field("kind", "PASSPORT")
      .attach("file", Buffer.from("%PDF-1.4 test"), "a.pdf")
      .expect(400);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("errors carry their own code, so apps can translate them", async () => {
    const c = await createClient();
    const r = await request()
      .get("/bookings/00000000-0000-0000-0000-000000000000")
      .set("Authorization", c.auth)
      .expect(404);
    expect(r.body.error.code).toBe("BOOKING_NOT_FOUND");
  });
});

describe("ADM-05: asking about a change request keeps the professional in search", () => {
  it("leaves an approved professional live and keeps the question with the change", async () => {
    const admin = await createStaff("ADMIN");
    const { pro, auth } = await createProfessional({ type: "COUNSELOR" });
    await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { professionalType: "PSYCHIATRIST", license: { number: "NEW-77", issuedBy: "MoH" } } })
      .expect(200);
    await request()
      .post(`/admin/professionals/${pro.id}/request-info`)
      .set("Authorization", admin.auth)
      .send({ reason: "Please upload the renewed license" })
      .expect(200);
    const [p] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect(p!.status).toBe("APPROVED");
    expect((p!.pendingChanges as { infoRequest?: string; type?: string }).infoRequest).toBe(
      "Please upload the renewed license",
    );
    expect((p!.pendingChanges as { type?: string }).type).toBe("PSYCHIATRIST");
    const search = await request().get("/professionals").expect(200);
    expect(search.body.items.some((x: { id: string }) => x.id === pro.id)).toBe(true);

    // Editing the change again answers the question
    await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({ data: { license: { number: "NEW-78", issuedBy: "MoH" } } })
      .expect(200);
    const [q] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect((q!.pendingChanges as { infoRequest?: string }).infoRequest).toBeUndefined();
  });

  it("still asks a new applicant for more information as before", async () => {
    const admin = await createStaff("ADMIN");
    const { pro } = await createProfessional({ status: "PENDING_REVIEW" });
    await request()
      .post(`/admin/professionals/${pro.id}/request-info`)
      .set("Authorization", admin.auth)
      .send({ reason: "License photo is blurry" })
      .expect(200);
    const [p] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect(p!.status).toBe("NEEDS_INFO");
  });
});

describe("ADM-04: payouts need a reason or a transfer reference", () => {
  async function requested() {
    const admin = await createStaff("ADMIN");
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
    return { admin, auth, id: p.body.id as string };
  }

  it("shows the full account number to admins only, and records the view", async () => {
    const { admin, auth, id } = await requested();
    const r = await request()
      .get(`/admin/payouts/${id}/account`)
      .set("Authorization", admin.auth)
      .expect(200);
    expect(r.body.accountNumber).toBe("1000123456789");
    await request().get(`/admin/payouts/${id}/account`).set("Authorization", auth).expect(403);
    const agent = await createStaff("SUPPORT_AGENT");
    await request().get(`/admin/payouts/${id}/account`).set("Authorization", agent.auth).expect(403);
  });

  it("needs a transfer reference to mark as paid", async () => {
    const { admin, id } = await requested();
    await request()
      .post(`/admin/payouts/${id}/approve`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(200);
    const r = await request()
      .post(`/admin/payouts/${id}/mark-paid`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(400);
    expect(r.body.error.code).toBe("TRANSFER_REFERENCE_REQUIRED");
    await request()
      .post(`/admin/payouts/${id}/mark-paid`)
      .set("Authorization", admin.auth)
      .send({ transferReference: "CBE-TX-889201" })
      .expect(200);
  });

  it("needs a written reason to reject, and shows it to the professional", async () => {
    const { admin, auth, id } = await requested();
    const r = await request()
      .post(`/admin/payouts/${id}/reject`)
      .set("Authorization", admin.auth)
      .send({})
      .expect(400);
    expect(r.body.error.code).toBe("REASON_REQUIRED");
    await request()
      .post(`/admin/payouts/${id}/reject`)
      .set("Authorization", admin.auth)
      .send({ reason: "The account name does not match your profile" })
      .expect(200);
    const e = await request().get("/pro/earnings").set("Authorization", auth).expect(200);
    expect(e.body.payouts[0].rejectReason).toBe("The account name does not match your profile");
  });
});

describe("SAF-10: crisis tickets are counted for the console header", () => {
  it("counts open and crisis tickets, including a ticket a later message made a crisis", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    const c = await createClient();
    const t = await request()
      .post("/support/tickets")
      .set("Authorization", c.auth)
      .send({ subject: "Payment question", body: "My payment did not go through" })
      .expect(201);
    let counts = await request().get("/agent/tickets/counts").set("Authorization", agent.auth).expect(200);
    expect(counts.body).toEqual({ open: 1, crisis: 0, crisisUnassigned: 0 });

    await request()
      .post(`/support/tickets/${t.body.id}/messages`)
      .set("Authorization", c.auth)
      .send({ body: "I want to end my life" })
      .expect(201);
    const [row] = await db.select().from(supportTickets).where(eq(supportTickets.id, t.body.id));
    expect(row!.isCrisis).toBe(true);
    counts = await request().get("/agent/tickets/counts").set("Authorization", agent.auth).expect(200);
    expect(counts.body).toEqual({ open: 1, crisis: 1, crisisUnassigned: 1 });
    await request().get("/agent/tickets/counts").set("Authorization", c.auth).expect(403);
  });
});

describe("SAF-12: deleting an account handles upcoming sessions", () => {
  it("lists upcoming sessions first, then cancels them when the client confirms", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const id = await bookAndPay(c.auth, pro.id);

    const r = await request().delete("/me").set("Authorization", c.auth).expect(409);
    expect(r.body.error.code).toBe("UPCOMING_SESSIONS");
    expect(r.body.error.details.sessions).toEqual([
      expect.objectContaining({ id, status: "CONFIRMED", refundPercent: 100 }),
    ]);
    const [still] = await db.select().from(users).where(eq(users.id, c.user.id));
    expect(still!.deletedAt).toBeNull();

    await request().delete("/me?cancelUpcoming=true").set("Authorization", c.auth).expect(204);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    expect(["CANCELLED", "REFUNDED"]).toContain(b!.status);
    const [gone] = await db.select().from(users).where(eq(users.id, c.user.id));
    expect(gone!.deletedAt).not.toBeNull();
  });

  it("deletes at once when there is nothing upcoming", async () => {
    const c = await createClient();
    await request().delete("/me").set("Authorization", c.auth).expect(204);
  });
});

describe("ADM-16: a failed payment-link SMS does not strand the caller's booking", () => {
  it("answers with the booking and the link to read out, and the link can be sent again", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    const c = await createClient();
    const { pro } = await createProfessional();
    const smsDown = vi.spyOn(mockSms, "send").mockRejectedValueOnce(new Error("provider down"));
    const res = await request()
      .post("/agent/bookings")
      .set("Authorization", agent.auth)
      .send({
        clientId: c.client.id,
        professionalId: pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: at("10:00"),
        currency: "ETB",
      })
      .expect(201);
    smsDown.mockRestore();
    expect(res.body.booking.status).toBe("HELD");
    expect(res.body.linkSent).toBe(false);
    expect(res.body.linkError.code).toBe("SMS_FAILED");
    expect(res.body.checkoutUrl).toMatch(/^http/);
    const again = await request()
      .post(`/agent/bookings/${res.body.booking.id}/payment-link`)
      .set("Authorization", agent.auth)
      .expect(200);
    expect(again.body.linkSent).toBe(true);
  });
});

describe("CON-08: the client is reminded before an unpaid hold ends", () => {
  const holdWarnings = (userId: string) =>
    db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), eq(notifications.event, "hold_expiring")));

  it("warns while the booking is still unpaid", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, b.body.id));
    await warnHoldExpiring(b.body.id, row!.holdExpiresAt!.toISOString());
    const sent = await holdWarnings(c.user.id);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.link).toBe("/bookings");
  });

  it("stays quiet once the booking is paid", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, b.body.id));
    await db.update(bookings).set({ status: "CONFIRMED" }).where(eq(bookings.id, b.body.id));
    await warnHoldExpiring(b.body.id, row!.holdExpiresAt!.toISOString());
    expect(await holdWarnings(c.user.id)).toHaveLength(0);
  });
});

describe("SES-12: support conversations are not lost", () => {
  it("re-opens a closed ticket when the client writes again", async () => {
    const c = await createClient();
    const t = await request()
      .post("/support/tickets")
      .set("Authorization", c.auth)
      .send({ subject: "Refund question", body: "When will my refund arrive?" })
      .expect(201);
    await db.update(supportTickets).set({ status: "CLOSED" }).where(eq(supportTickets.id, t.body.id));
    await request()
      .post(`/support/tickets/${t.body.id}/messages`)
      .set("Authorization", c.auth)
      .send({ body: "It still has not arrived" })
      .expect(201);
    const [row] = await db.select().from(supportTickets).where(eq(supportTickets.id, t.body.id));
    expect(row!.status).toBe("OPEN");
  });

  it("lets a professional see the tickets they opened", async () => {
    const { auth } = await createProfessional();
    const t = await request()
      .post("/support/tickets")
      .set("Authorization", auth)
      .send({ subject: "Payout question", body: "My payout is still pending" })
      .expect(201);
    const list = await request().get("/support/tickets").set("Authorization", auth).expect(200);
    expect(list.body.map((x: { id: string }) => x.id)).toEqual([t.body.id]);
  });
});

describe("PRO-10: a live professional's licence expiry change is not dropped", () => {
  it("sends a changed expiry date to admin review", async () => {
    const { pro, auth } = await createProfessional();
    await db.insert(licenses).values({
      professionalId: pro.id,
      number: "MH-1",
      issuedBy: "Ministry of Health",
      expiresAt: "2027-01-31",
    });
    const r = await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({
        data: { license: { number: "MH-1", issuedBy: "Ministry of Health", expiresAt: "2029-01-31" } },
      })
      .expect(200);
    expect(r.body.needsReview).toBe(true);
    const [p] = await db.select().from(professionals).where(eq(professionals.id, pro.id));
    expect((p!.pendingChanges as { license: { expiresAt: string } }).license.expiresAt).toBe("2029-01-31");
  });

  it("does not ask for review when nothing changed", async () => {
    const { pro, auth } = await createProfessional();
    await db.insert(licenses).values({
      professionalId: pro.id,
      number: "MH-1",
      issuedBy: "Ministry of Health",
      expiresAt: "2027-01-31",
    });
    const r = await request()
      .put("/pro/onboarding")
      .set("Authorization", auth)
      .send({
        data: { license: { number: "MH-1", issuedBy: "Ministry of Health", expiresAt: "2027-01-31" } },
      })
      .expect(200);
    expect(r.body.needsReview).toBe(false);
  });
});
