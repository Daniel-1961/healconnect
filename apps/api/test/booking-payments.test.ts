// Prompts 7 and 8: holds, expiry, double booking, payments (webhook signature, idempotency, every status),
// refunds, manual accept, follow-ups, contact access, completion and payouts.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  contactAccessRecords,
  notifications,
  earningEntries,
  notificationDeliveries,
  paymentTransactions,
  refundRequests,
  timeSlots,
  transactionLogs,
} from "../src/db/schema";
import {
  acceptDeadlinePassed,
  completeBooking,
  expireHold,
  sweep,
} from "../src/features/booking/booking.service";
import { applyVerifiedResult, canTransition } from "../src/features/payments/payment.service";
import { mockPayments } from "../src/providers/payments";
import { mockSms } from "../src/providers/sms";
import {
  addisDate,
  addisInstant,
  createClient,
  createProfessional,
  request,
  resetDb,
  setPayoutAccount,
} from "./helpers";

beforeEach(resetDb);

const day = () => addisDate(3);
const at = (time: string) => addisInstant(day(), time);

function book(auth: string, professionalId: string, time = "10:00", extra: Record<string, unknown> = {}) {
  return request()
    .post("/bookings")
    .set("Authorization", auth)
    .send({
      professionalId,
      sessionType: "VIDEO",
      durationMinutes: 50,
      startsAt: at(time),
      currency: "ETB",
      ...extra,
    });
}

function payWebhook(reference: string, status: "SUCCESSFUL" | "FAILED" | "CANCELLED", eventId?: string) {
  mockPayments.setOutcome(reference, status);
  const { body, signature } = mockPayments.signedWebhook(reference, status, eventId);
  return request()
    .post("/payments/webhook/mock")
    .set("Content-Type", "application/json")
    .set("x-mock-signature", signature)
    .send(body);
}

async function bookAndPay(clientAuth: string, professionalId: string, time = "10:00") {
  const b = await book(clientAuth, professionalId, time).expect(201);
  const pay = await request()
    .post("/payments/start")
    .set("Authorization", clientAuth)
    .send({ bookingId: b.body.id })
    .expect(200);
  await payWebhook(pay.body.reference, "SUCCESSFUL").expect(200);
  return { bookingId: b.body.id as string, reference: pay.body.reference as string };
}

describe("booking holds and double booking (FR-13)", () => {
  it("creates a HELD booking with a 15-minute hold and the fee price", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const res = await book(c.auth, pro.id).expect(201);
    expect(res.body.status).toBe("HELD");
    expect(res.body.price).toBe(1000);
    const holdMs = new Date(res.body.holdExpiresAt).getTime() - Date.now();
    expect(holdMs).toBeGreaterThan(14 * 60_000);
    expect(holdMs).toBeLessThanOrEqual(15 * 60_000);
  });

  it("rejects times outside working hours or off the slot grid", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ hours: ["09:00", "12:00"] });
    expect((await book(c.auth, pro.id, "18:00")).body.error.code).toBe("SLOT_UNAVAILABLE");
    expect((await book(c.auth, pro.id, "10:15")).body.error.code).toBe("SLOT_UNAVAILABLE");
    expect((await book(c.auth, pro.id, "10:00", { durationMinutes: 45 })).body.error.code).toBe("NO_FEE");
  });

  it("prevents double booking, even with simultaneous requests", async () => {
    const { pro } = await createProfessional();
    const clients = await Promise.all([1, 2, 3, 4, 5].map(() => createClient()));
    const results = await Promise.all(clients.map((c) => book(c.auth, pro.id, "11:00")));
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    const slots = await db.select().from(timeSlots).where(eq(timeSlots.professionalId, pro.id));
    expect(slots).toHaveLength(1);
  });

  it("blocks overlapping bookings of different lengths at the database level", async () => {
    const { pro } = await createProfessional();
    const a = await createClient();
    const b = await createClient();
    await book(a.auth, pro.id, "10:00").expect(201); // 10:00-10:50
    // A 30-minute session at 10:30 overlaps; the slot generator already hides it, and the DB constraint backs it up.
    const r = await book(b.auth, pro.id, "10:30", { durationMinutes: 30 });
    expect(r.status).toBe(409);
  });

  it("releases the slot when the hold expires, then the time can be booked again", async () => {
    const { pro } = await createProfessional();
    const a = await createClient();
    const b = await createClient();
    const res = await book(a.auth, pro.id, "14:00").expect(201);
    const pay = await request()
      .post("/payments/start")
      .set("Authorization", a.auth)
      .send({ bookingId: res.body.id })
      .expect(200);
    expect(await expireHold(res.body.id)).toBe(false); // not yet expired
    await db
      .update(bookings)
      .set({ holdExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, res.body.id));
    await sweep();
    const [after] = await db.select().from(bookings).where(eq(bookings.id, res.body.id));
    expect(after!.status).toBe("CANCELLED");
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, pay.body.reference));
    expect(p!.status).toBe("EXPIRED");
    await book(b.auth, pro.id, "14:00").expect(201);
    // Late payment for the expired hold: slot is taken, so the client is refunded in full
    await payWebhook(pay.body.reference, "SUCCESSFUL").expect(200);
    const [late] = await db.select().from(bookings).where(eq(bookings.id, res.body.id));
    expect(late!.status).toBe("REFUNDED");
    const [lp] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, pay.body.reference));
    expect(lp!.status).toBe("REFUNDED");
  });

  it("re-claims the slot if a late payment arrives and the time is still free", async () => {
    const { pro } = await createProfessional();
    const a = await createClient();
    const res = await book(a.auth, pro.id, "15:00").expect(201);
    const pay = await request()
      .post("/payments/start")
      .set("Authorization", a.auth)
      .send({ bookingId: res.body.id });
    await db
      .update(bookings)
      .set({ holdExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, res.body.id));
    await expireHold(res.body.id);
    await payWebhook(pay.body.reference, "SUCCESSFUL");
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.body.id));
    expect(b!.status).toBe("CONFIRMED");
  });
});

describe("payments (FR-06, SRS 12)", () => {
  it("confirms the booking after a signed webhook + server verify, with a discreet description", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const { bookingId, reference } = await bookAndPay(c.auth, pro.id);
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference));
    expect(p!.status).toBe("SUCCESSFUL");
    expect(p!.description).toBe("HealConnect appointment");
    const dto = await request().get(`/bookings/${bookingId}`).set("Authorization", c.auth).expect(200);
    expect(dto.body.status).toBe("CONFIRMED");
    expect(dto.body.sessionId).toBeTruthy();
    // Both sides notified; SMS text is discreet
    const sms = mockSms.sent
      .slice(-2)
      .map((m) => m.text)
      .join(" ");
    expect(sms).toMatch(/HealConnect appointment/);
    expect(sms).not.toMatch(/mental|therap|psych|depress|anxi/i);
    // Delivery log has no message content
    const deliveries = await db.select().from(notificationDeliveries);
    expect(deliveries.length).toBeGreaterThan(0);
    expect(Object.keys(deliveries[0]!)).not.toContain("body");
  });

  it("rejects webhooks with a bad or missing signature", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b.body.id });
    mockPayments.setOutcome(pay.body.reference, "SUCCESSFUL");
    const { body } = mockPayments.signedWebhook(pay.body.reference, "SUCCESSFUL");
    await request()
      .post("/payments/webhook/mock")
      .set("Content-Type", "application/json")
      .set("x-mock-signature", "deadbeef")
      .send(body)
      .expect(401);
    await request()
      .post("/payments/webhook/mock")
      .set("Content-Type", "application/json")
      .send(body)
      .expect(401);
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, pay.body.reference));
    expect(p!.status).toBe("PENDING");
  });

  it("is idempotent: the same event twice is processed once", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b.body.id });
    await payWebhook(pay.body.reference, "SUCCESSFUL", "evt-1").expect(200);
    await payWebhook(pay.body.reference, "SUCCESSFUL", "evt-1").expect(200);
    // A different event id, and a client-triggered verify, do not change anything either
    await payWebhook(pay.body.reference, "SUCCESSFUL", "evt-2").expect(200);
    await request().get(`/payments/${pay.body.reference}`).set("Authorization", c.auth).expect(200);
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, pay.body.reference));
    const logs = await db
      .select()
      .from(transactionLogs)
      .where(and(eq(transactionLogs.paymentId, p!.id), eq(transactionLogs.event, "status_changed")));
    expect(logs).toHaveLength(1);
    const confirmed = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, c.user.id), eq(notifications.event, "booking_confirmed")));
    expect(confirmed).toHaveLength(1);
  });

  it("does not trust the amount: a mismatch marks the payment FAILED and keeps the booking unpaid", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b.body.id });
    mockPayments.setOutcome(pay.body.reference, "SUCCESSFUL", 1, "ETB");
    const { body, signature } = mockPayments.signedWebhook(pay.body.reference, "SUCCESSFUL");
    await request()
      .post("/payments/webhook/mock")
      .set("Content-Type", "application/json")
      .set("x-mock-signature", signature)
      .send(body)
      .expect(200);
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, pay.body.reference));
    expect(p!.status).toBe("FAILED");
    expect(p!.failureReason).toMatch(/match/);
    const [bk] = await db.select().from(bookings).where(eq(bookings.id, b.body.id));
    expect(bk!.status).toBe("HELD");
  });

  it("handles FAILED and CANCELLED, and the client can try again", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const p1 = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b.body.id });
    await payWebhook(p1.body.reference, "FAILED");
    expect(
      (await request().get(`/payments/${p1.body.reference}`).set("Authorization", c.auth)).body.status,
    ).toBe("FAILED");
    const p2 = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b.body.id });
    expect(p2.body.reference).not.toBe(p1.body.reference);
    await payWebhook(p2.body.reference, "CANCELLED");
    expect(
      (await request().get(`/payments/${p2.body.reference}`).set("Authorization", c.auth)).body.status,
    ).toBe("CANCELLED");
    const p3 = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b.body.id });
    await payWebhook(p3.body.reference, "SUCCESSFUL");
    expect(
      (await request().get(`/payments/${p3.body.reference}`).set("Authorization", c.auth)).body.bookingStatus,
    ).toBe("CONFIRMED");
  });

  it("follows the SRS 12.5 status rules", () => {
    expect(canTransition("PENDING", "SUCCESSFUL")).toBe(true);
    expect(canTransition("PENDING", "EXPIRED")).toBe(true);
    expect(canTransition("FAILED", "SUCCESSFUL")).toBe(false);
    expect(canTransition("SUCCESSFUL", "FAILED")).toBe(false);
    expect(canTransition("SUCCESSFUL", "PARTIALLY_REFUNDED")).toBe(true);
    expect(canTransition("PARTIALLY_REFUNDED", "REFUNDED")).toBe(true);
    expect(canTransition("REFUNDED", "SUCCESSFUL")).toBe(false);
  });

  it("ignores a late FAILED event after success", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const { reference } = await bookAndPay(c.auth, pro.id);
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference));
    const status = await applyVerifiedResult(
      p!.id,
      { status: "FAILED", amount: 1000, currency: "ETB", reference },
      "WEBHOOK",
      "late-evt",
    );
    expect(status).toBe("SUCCESSFUL");
  });

  it("another client cannot pay for or see someone else's booking (IDOR)", async () => {
    const a = await createClient();
    const b = await createClient();
    const { pro } = await createProfessional();
    const res = await book(a.auth, pro.id).expect(201);
    await request()
      .post("/payments/start")
      .set("Authorization", b.auth)
      .send({ bookingId: res.body.id })
      .expect(404);
    await request().get(`/bookings/${res.body.id}`).set("Authorization", b.auth).expect(404);
    await request().post(`/bookings/${res.body.id}/cancel`).set("Authorization", b.auth).send({}).expect(404);
  });
});

describe("cancellations and refunds", () => {
  it("refunds 100% when the client cancels 24h+ ahead and frees the slot", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const { bookingId, reference } = await bookAndPay(c.auth, pro.id);
    const r = await request()
      .post(`/bookings/${bookingId}/cancel`)
      .set("Authorization", c.auth)
      .send({ reason: "Changed plans" })
      .expect(200);
    expect(r.body.refundPercent).toBe(100);
    expect(r.body.refundedAmount).toBe(1000);
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference));
    expect(p!.status).toBe("REFUNDED");
    expect(await db.select().from(timeSlots).where(eq(timeSlots.bookingId, bookingId))).toHaveLength(0);
  });

  it("refunds 50% between 4h and 24h, and records a partial refund", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const { bookingId, reference } = await bookAndPay(c.auth, pro.id);
    const soon = new Date(Date.now() + 10 * 3_600_000);
    await db
      .update(bookings)
      .set({ startsAt: soon, endsAt: new Date(soon.getTime() + 50 * 60_000) })
      .where(eq(bookings.id, bookingId));
    const r = await request()
      .post(`/bookings/${bookingId}/cancel`)
      .set("Authorization", c.auth)
      .send({})
      .expect(200);
    expect(r.body.refundPercent).toBe(50);
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference));
    expect(p!.status).toBe("PARTIALLY_REFUNDED");
    expect(p!.refundedAmount).toBe(500);
  });

  it("professional decline gives a full refund and status REFUNDED", async () => {
    const c = await createClient();
    const { pro, auth: proAuth } = await createProfessional();
    const { bookingId } = await bookAndPay(c.auth, pro.id);
    const r = await request()
      .post(`/pro/bookings/${bookingId}/decline`)
      .set("Authorization", proAuth)
      .send({})
      .expect(200);
    expect(r.body.status).toBe("REFUNDED");
    const refunds = await db.select().from(refundRequests).where(eq(refundRequests.bookingId, bookingId));
    expect(refunds[0]!.amount).toBe(1000);
    expect(refunds[0]!.status).toBe("PROCESSED");
  });

  it("reschedules within policy and moves the claimed slot", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const { bookingId } = await bookAndPay(c.auth, pro.id, "10:00");
    const r = await request()
      .post(`/bookings/${bookingId}/reschedule`)
      .set("Authorization", c.auth)
      .send({ startsAt: at("13:00") })
      .expect(200);
    expect(r.body.startsAt).toBe(at("13:00"));
    const [slot] = await db.select().from(timeSlots).where(eq(timeSlots.bookingId, bookingId));
    expect(slot!.startsAt.toISOString()).toBe(at("13:00"));
    // The old time is free again
    const other = await createClient();
    await book(other.auth, pro.id, "10:00").expect(201);
  });
});

describe("manual accept, follow-up, completion, contact and payouts", () => {
  it("manual accept: PENDING_ACCEPT, then auto-refund when 12h pass without accept", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ instantBooking: false });
    const { bookingId, reference } = await bookAndPay(c.auth, pro.id);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
    expect(b!.status).toBe("PENDING_ACCEPT");
    expect(b!.acceptDeadline!.getTime() - Date.now()).toBeGreaterThan(11 * 3_600_000);
    await db
      .update(bookings)
      .set({ acceptDeadline: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, bookingId));
    expect(await acceptDeadlinePassed(bookingId)).toBe(true);
    const [after] = await db.select().from(bookings).where(eq(bookings.id, bookingId));
    expect(after!.status).toBe("REFUNDED");
    const [p] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference));
    expect(p!.status).toBe("REFUNDED");
  });

  it("manual accept: professional accepts and the booking is confirmed", async () => {
    const c = await createClient();
    const { pro, auth } = await createProfessional({ instantBooking: false });
    const { bookingId } = await bookAndPay(c.auth, pro.id);
    const pending = await request().get("/pro/bookings?scope=pending").set("Authorization", auth).expect(200);
    expect(pending.body[0].client.displayName).toMatch(/^Nick/); // anonymous by default (FR-16)
    const r = await request()
      .post(`/pro/bookings/${bookingId}/accept`)
      .set("Authorization", auth)
      .expect(200);
    expect(r.body.status).toBe("CONFIRMED");
  });

  it("completes after the end, credits the professional minus commission, then allows a free follow-up", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ freeFollowUpDays: 7 });
    const { bookingId } = await bookAndPay(c.auth, pro.id);
    const past = new Date(Date.now() - 2 * 3_600_000);
    await db
      .update(bookings)
      .set({ startsAt: past, endsAt: new Date(past.getTime() + 50 * 60_000) })
      .where(eq(bookings.id, bookingId));
    expect(await completeBooking(bookingId)).toBe(true);
    const [e] = await db.select().from(earningEntries).where(eq(earningEntries.bookingId, bookingId));
    expect(e!.amount).toBe(850); // 1000 - 15%
    expect(await completeBooking(bookingId)).toBe(false); // idempotent

    const elig = await request().get(`/follow-up/${pro.id}`).set("Authorization", c.auth).expect(200);
    expect(elig.body.eligible).toBe(true);
    const f = await book(c.auth, pro.id, "11:00", { isFollowUp: true }).expect(201);
    expect(f.body.price).toBe(0);
    expect(f.body.status).toBe("CONFIRMED"); // no payment step
    expect(f.body.isFollowUp).toBe(true);
    // Only one free follow-up per session
    expect((await book(c.auth, pro.id, "12:00", { isFollowUp: true })).body.error.code).toBe(
      "FOLLOW_UP_NOT_AVAILABLE",
    );
  });

  it("contact rules: in-app sessions show nothing; in-person shows the clinic; personal only if enabled and unlocked", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ allowContactUnlock: false });
    const { bookingId } = await bookAndPay(c.auth, pro.id, "10:00");
    expect(
      (await request().get(`/bookings/${bookingId}`).set("Authorization", c.auth)).body.contact,
    ).toBeNull();
    await request().post(`/bookings/${bookingId}/unlock-contact`).set("Authorization", c.auth).expect(403);

    const b2 = await book(c.auth, pro.id, "13:00", { sessionType: "IN_PERSON" }).expect(201);
    expect(b2.body.contact).toBeNull(); // not paid yet
    const pay = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b2.body.id });
    await payWebhook(pay.body.reference, "SUCCESSFUL");
    const ip = await request().get(`/bookings/${b2.body.id}`).set("Authorization", c.auth).expect(200);
    expect(ip.body.contact.clinicAddress).toBe("Bole, Addis Ababa");
    expect(ip.body.contact.personalPhone).toBeUndefined();

    const { pro: open } = await createProfessional({ allowContactUnlock: true });
    const { bookingId: b3 } = await bookAndPay(c.auth, open.id, "10:00");
    expect((await request().get(`/bookings/${b3}`).set("Authorization", c.auth)).body.contact).toBeNull();
    const unlocked = await request()
      .post(`/bookings/${b3}/unlock-contact`)
      .set("Authorization", c.auth)
      .expect(200);
    expect(unlocked.body.personalPhone).toMatch(/^\+251/);
    const records = await db
      .select()
      .from(contactAccessRecords)
      .where(eq(contactAccessRecords.clientId, c.client.id));
    expect(records.map((r) => r.kind).sort()).toEqual(["CLINIC", "PERSONAL"]);
  });

  it("payout requests respect the balance and reserve the amount", async () => {
    const { pro, auth } = await createProfessional();
    await db
      .insert(earningEntries)
      .values({ professionalId: pro.id, type: "ADJUSTMENT", amount: 2000, currency: "ETB" });
    await setPayoutAccount(auth, { bankCode: "855", accountName: "Pro Person", accountNumber: "0911223344" });
    const body = { amountEtb: 1500 };
    const r = await request().post("/pro/payouts").set("Authorization", auth).send(body).expect(201);
    expect(r.body.status).toBe("REQUESTED");
    await request().post("/pro/payouts").set("Authorization", auth).send(body).expect(400);
    const e = await request().get("/pro/earnings").set("Authorization", auth).expect(200);
    expect(e.body.balance.ETB).toBe(500);
    expect(e.body.payouts[0].accountNumberMasked).toBe("•••• 3344");
    expect(JSON.stringify(e.body)).not.toContain("0911223344");
  });
});
