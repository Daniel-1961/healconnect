// Payment reliability: confirmation without the client coming back, refunds the provider refuses (ADM-01),
// and pressing Pay again on the client's own hold (WEB-01).
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { bookings, paymentTransactions, refundRequests, transactionLogs } from "../src/db/schema";
import { sweep } from "../src/features/booking/booking.service";
import { reconcilePayments } from "../src/features/payments/payment.service";
import { mockPayments } from "../src/providers/payments";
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
      shareRealName: false,
      isFollowUp: false,
      ...extra,
    });
}
const startPay = (auth: string, bookingId: string) =>
  request().post("/payments/start").set("Authorization", auth).send({ bookingId });
const bookingStatus = async (id: string) =>
  (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!.status;
const paymentOf = async (reference: string) =>
  (await db.select().from(paymentTransactions).where(eq(paymentTransactions.reference, reference)))[0]!;

/** The client paid on the provider's page, but no webhook came and the client never returned. */
const paidSilently = (reference: string) => mockPayments.setOutcome(reference, "SUCCESSFUL");

describe("confirmation without the client returning", () => {
  it("the worker sweep verifies open payments and confirms the booking", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await startPay(c.auth, b.body.id).expect(200);
    paidSilently(pay.body.reference);
    await reconcilePayments(); // too fresh: the client may still be on the checkout page
    expect(await bookingStatus(b.body.id)).toBe("HELD");
    await reconcilePayments(new Date(Date.now() + 2 * 60_000));
    expect(await bookingStatus(b.body.id)).toBe("CONFIRMED");
    const logs = await db
      .select()
      .from(transactionLogs)
      .where(eq(transactionLogs.paymentId, (await paymentOf(pay.body.reference)).id));
    expect(logs.some((l) => l.event === "status_changed" && l.source === "SYSTEM")).toBe(true);
  });

  it("a paid hold is confirmed, not released, when the hold time ends", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await startPay(c.auth, b.body.id).expect(200);
    paidSilently(pay.body.reference);
    await db
      .update(bookings)
      .set({ holdExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, b.body.id));
    await sweep();
    expect(await bookingStatus(b.body.id)).toBe("CONFIRMED");
    expect((await paymentOf(pay.body.reference)).status).toBe("SUCCESSFUL");
  });

  it("money that arrives after the hold expired is still picked up and the slot re-claimed", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await startPay(c.auth, b.body.id).expect(200);
    await db
      .update(bookings)
      .set({ holdExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, b.body.id));
    await sweep();
    expect((await paymentOf(pay.body.reference)).status).toBe("EXPIRED");
    paidSilently(pay.body.reference);
    await reconcilePayments();
    expect((await paymentOf(pay.body.reference)).status).toBe("SUCCESSFUL");
    expect(await bookingStatus(b.body.id)).toBe("CONFIRMED");
  });

  it("Chapa's GET callback (unsigned) triggers a server-side verify", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await startPay(c.auth, b.body.id).expect(200);
    // An unpaid reference: nothing changes, whatever the query string claims
    await request().get(`/payments/webhook/chapa?trx_ref=${pay.body.reference}&status=success`).expect(200);
    expect(await bookingStatus(b.body.id)).toBe("HELD");
    paidSilently(pay.body.reference);
    await request().get(`/payments/webhook/chapa?trx_ref=${pay.body.reference}&status=success`).expect(200);
    expect(await bookingStatus(b.body.id)).toBe("CONFIRMED");
    await request().get("/payments/webhook/chapa?trx_ref=HC-UNKNOWN").expect(200);
    await request().get("/payments/webhook/arifpay?trx_ref=x").expect(404);
  });
});

describe("refunds the provider refuses (ADM-01)", () => {
  async function paidBooking() {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const pay = await startPay(c.auth, b.body.id).expect(200);
    paidSilently(pay.body.reference);
    await request().get(`/payments/${pay.body.reference}`).set("Authorization", c.auth).expect(200);
    return { client: c, bookingId: b.body.id as string, payment: await paymentOf(pay.body.reference) };
  }

  it("shows a failed refund as failed with the reason, keeps the money unrefunded, and can be retried", async () => {
    const admin = await createStaff("ADMIN");
    const { payment } = await paidBooking();
    mockPayments.refundError = "Chapa 400: We cannot process refund for this transaction.";
    const r = await request()
      .post(`/admin/payments/${payment.id}/refund`)
      .set("Authorization", admin.auth)
      .send({ amount: 1000, reason: "Client request" });
    expect(r.status).toBe(502);
    expect(r.body.error.code).toBe("REFUND_FAILED");
    expect(r.body.error.message).toMatch(/cannot process refund/);
    expect((await paymentOf(payment.reference)).status).toBe("SUCCESSFUL");
    expect((await paymentOf(payment.reference)).refundedAmount).toBe(0);

    const list = await request().get("/admin/refunds").set("Authorization", admin.auth).expect(200);
    expect(list.body[0]).toMatchObject({
      status: "FAILED",
      failureReason: expect.stringMatching(/cannot process refund/),
    });

    const retry = await request()
      .post(`/admin/refunds/${list.body[0].id}/retry`)
      .set("Authorization", admin.auth)
      .expect(200);
    expect(retry.body.status).toBe("PROCESSED");
    expect((await paymentOf(payment.reference)).status).toBe("REFUNDED");
    // A processed refund cannot be retried (no double refund)
    expect(
      (await request().post(`/admin/refunds/${list.body[0].id}/retry`).set("Authorization", admin.auth)).body
        .error.code,
    ).toBe("NOT_RETRYABLE");
  });

  it("an automatic refund that fails is recorded as FAILED for the admin queue", async () => {
    const { client, bookingId, payment } = await paidBooking();
    mockPayments.refundError = "Chapa 503";
    await request()
      .post(`/bookings/${bookingId}/cancel`)
      .set("Authorization", client.auth)
      .send({ reason: "Changed plans" })
      .expect(200);
    const [req] = await db.select().from(refundRequests).where(eq(refundRequests.paymentId, payment.id));
    expect(req).toMatchObject({ status: "FAILED", failureReason: "Chapa 503", isAutomatic: true });
    expect((await paymentOf(payment.reference)).status).toBe("SUCCESSFUL");
  });
});

describe("pressing Pay again on the client's own hold (WEB-01)", () => {
  it("reuses the hold and the open checkout instead of reporting the time as taken", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const first = await book(c.auth, pro.id).expect(201);
    const p1 = await startPay(c.auth, first.body.id).expect(200);
    const again = await book(c.auth, pro.id, { clientNote: "Changed my note" }).expect(201);
    expect(again.body.id).toBe(first.body.id);
    const p2 = await startPay(c.auth, again.body.id).expect(200);
    expect(p2.body.reference).toBe(p1.body.reference);
    expect(p2.body.checkoutUrl).toBe(p1.body.checkoutUrl);
  });

  it("starts a fresh checkout when the client cancelled on the provider's page", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const p1 = await startPay(c.auth, b.body.id).expect(200);
    mockPayments.setOutcome(p1.body.reference, "CANCELLED"); // no webhook arrived
    await book(c.auth, pro.id).expect(201);
    const p2 = await startPay(c.auth, b.body.id).expect(200);
    expect(p2.body.reference).not.toBe(p1.body.reference);
    expect((await paymentOf(p1.body.reference)).status).toBe("CANCELLED");
  });

  it("returns the confirmed booking if the earlier checkout was paid meanwhile", async () => {
    const c = await createClient();
    const { pro } = await createProfessional();
    const b = await book(c.auth, pro.id).expect(201);
    const p1 = await startPay(c.auth, b.body.id).expect(200);
    paidSilently(p1.body.reference);
    const again = await book(c.auth, pro.id).expect(201);
    expect(again.body.id).toBe(b.body.id);
    expect(again.body.status).toBe("CONFIRMED");
  });

  it("releases the old hold when the client changes their choice for the same time", async () => {
    const c = await createClient();
    const { pro } = await createProfessional({ acceptsAbroad: true });
    const etb = await book(c.auth, pro.id).expect(201);
    await startPay(c.auth, etb.body.id).expect(200);
    const usd = await book(c.auth, pro.id, { currency: "USD" }).expect(201);
    expect(usd.body.id).not.toBe(etb.body.id);
    expect(usd.body.price).toBe(25);
    expect(await bookingStatus(etb.body.id)).toBe("CANCELLED");
    const shorter = await book(c.auth, pro.id, { currency: "USD", durationMinutes: 30 }).expect(201);
    expect(await bookingStatus(usd.body.id)).toBe("CANCELLED");
    expect(shorter.body.price).toBe(15);
  });

  it("still protects the time from other clients", async () => {
    const a = await createClient();
    const b = await createClient();
    const { pro } = await createProfessional();
    await book(a.auth, pro.id).expect(201);
    expect((await book(b.auth, pro.id)).status).toBe(409);
  });
});
