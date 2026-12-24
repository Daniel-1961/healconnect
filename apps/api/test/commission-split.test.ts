// The split of every paid session: HealConnect's commission and the professional's (or organization's) share,
// fixed at booking, recorded on the earnings line, taken back in part on refunds, and shown to the admin.
// Package sessions carry their part of the package price, so the professional is paid for them too.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  clientPackages,
  consultationPackages,
  earningEntries,
  paymentTransactions,
} from "../src/db/schema";
import { completeBooking } from "../src/features/booking/booking.service";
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

const at = (time: string, days = 3) => addisInstant(addisDate(days), time);

function payWebhook(reference: string) {
  mockPayments.setOutcome(reference, "SUCCESSFUL");
  const { body, signature } = mockPayments.signedWebhook(reference, "SUCCESSFUL");
  return request()
    .post("/payments/webhook/mock")
    .set("Content-Type", "application/json")
    .set("x-mock-signature", signature)
    .send(body)
    .expect(200);
}

function book(auth: string, professionalId: string, time: string, extra: Record<string, unknown> = {}) {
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
    })
    .expect(201);
}

async function bookAndPay(auth: string, professionalId: string, time = "10:00") {
  const b = await book(auth, professionalId, time);
  const pay = await request()
    .post("/payments/start")
    .set("Authorization", auth)
    .send({ bookingId: b.body.id })
    .expect(200);
  await payWebhook(pay.body.reference);
  return b.body.id as string;
}

/** Move the session into the past and complete it. */
async function give(bookingId: string) {
  const past = new Date(Date.now() - 2 * 3_600_000);
  await db
    .update(bookings)
    .set({ startsAt: past, endsAt: new Date(past.getTime() + 50 * 60_000) })
    .where(eq(bookings.id, bookingId));
  expect(await completeBooking(bookingId)).toBe(true);
}

const line = async (bookingId: string, type: "SESSION_EARNING" | "REFUND_REVERSAL" = "SESSION_EARNING") =>
  (
    await db
      .select()
      .from(earningEntries)
      .where(and(eq(earningEntries.bookingId, bookingId), eq(earningEntries.type, type)))
  )[0]!;

describe("the split of a paid session", () => {
  it("is fixed at booking, recorded when the session is given, and shown to the professional and the admin", async () => {
    const c = await createClient();
    const pr = await createProfessional();
    const id = await bookAndPay(c.auth, pr.pro.id);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
    expect(b).toMatchObject({ price: 1000, commissionPercent: 15, commissionAmount: 150, payeeAmount: 850 });

    await give(id);
    expect(await line(id)).toMatchObject({ amount: 850, grossAmount: 1000, commissionAmount: 150 });

    const e = await request().get("/pro/earnings").set("Authorization", pr.auth).expect(200);
    expect(e.body.ledger[0].split).toEqual({
      fee: 1000,
      commission: 150,
      commissionPercent: 15,
      packageSession: false,
    });

    const sa = await createStaff("SUPER_ADMIN");
    const list = await request().get("/admin/payments").set("Authorization", sa.auth).expect(200);
    expect(list.body.items[0]).toMatchObject({
      amount: 1000,
      commissionPercent: 15,
      commissionAmount: 150,
      payeeAmount: 850,
      payeeIsOrganization: false,
      isPackage: false,
    });
    const csv = await request().get("/admin/payments/export.csv").set("Authorization", sa.auth).expect(200);
    expect(csv.text.split("\n")[0]).toContain("commission,payee_share,payee");
    expect(csv.text).toContain(",15,150,850,professional");

    const dash = await request().get("/admin/stats").set("Authorization", sa.auth).expect(200);
    expect(dash.body.commission30d.ETB).toBe(150);
    expect(dash.body.credited30d.ETB).toBe(850);
  });

  it("a refund after the session takes back the same part of the share and of the commission", async () => {
    const c = await createClient();
    const pr = await createProfessional();
    const id = await bookAndPay(c.auth, pr.pro.id);
    await give(id);
    const [pay] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.bookingId, id));
    const sa = await createStaff("SUPER_ADMIN");
    await request()
      .post(`/admin/payments/${pay!.id}/refund`)
      .set("Authorization", sa.auth)
      .send({ amount: 500, reason: "Half refund" })
      .expect(200);
    expect(await line(id, "REFUND_REVERSAL")).toMatchObject({
      amount: -425,
      grossAmount: -500,
      commissionAmount: -75,
    });
    const dash = await request().get("/admin/stats").set("Authorization", sa.auth).expect(200);
    expect(dash.body.commission30d.ETB).toBe(75);
    expect(dash.body.credited30d.ETB).toBe(425);
  });
});

describe("package sessions", () => {
  async function buyPackage(
    clientAuth: string,
    professionalId: string,
    priceEtb: number,
    sessionCount: number,
  ) {
    const [pkg] = await db
      .insert(consultationPackages)
      .values({
        professionalId,
        name: "Three sessions",
        sessionCount,
        sessionType: "VIDEO",
        durationMinutes: 50,
        priceEtb,
        priceUsd: 30,
      })
      .returning();
    const pay = await request()
      .post("/payments/package")
      .set("Authorization", clientAuth)
      .send({ packageId: pkg!.id })
      .expect(200);
    await payWebhook(pay.body.reference);
    const [cp] = await db.select().from(clientPackages).where(eq(clientPackages.packageId, pkg!.id));
    expect(cp!.paid).toBe(true);
    return { clientPackageId: cp!.id, reference: pay.body.reference as string };
  }

  it("each session carries its part of the package price, so the professional is paid for it", async () => {
    const c = await createClient();
    const pr = await createProfessional();
    const { clientPackageId } = await buyPackage(c.auth, pr.pro.id, 1000, 3);

    const ids: string[] = [];
    for (const time of ["09:00", "11:00", "13:00"]) {
      const b = await book(c.auth, pr.pro.id, time, { packageId: clientPackageId });
      expect(b.body.price).toBe(0); // the client pays nothing more
      ids.push(b.body.id);
    }
    const values = await Promise.all(
      ids.map(async (id) => (await db.select().from(bookings).where(eq(bookings.id, id)))[0]!.packageValue),
    );
    expect(values).toEqual([333, 333, 334]); // adds up to what the client paid

    for (const id of ids) await give(id);
    const lines = await Promise.all(ids.map((id) => line(id)));
    expect(lines.map((l) => l.amount)).toEqual([283, 283, 284]);
    expect(lines.reduce((s, l) => s + l.amount + l.commissionAmount!, 0)).toBe(1000);

    const e = await request().get("/pro/earnings").set("Authorization", pr.auth).expect(200);
    expect(e.body.ledger[0].split.packageSession).toBe(true);
    const sa = await createStaff("SUPER_ADMIN");
    const list = await request().get("/admin/payments").set("Authorization", sa.auth).expect(200);
    expect(list.body.items.find((r: { isPackage: boolean }) => r.isPackage)).toBeTruthy();
  });

  it("a fully refunded package cannot be used for more sessions", async () => {
    const c = await createClient();
    const pr = await createProfessional();
    const { clientPackageId, reference } = await buyPackage(c.auth, pr.pro.id, 900, 3);
    const [pay] = await db
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.reference, reference));
    const sa = await createStaff("SUPER_ADMIN");
    await request()
      .post(`/admin/payments/${pay!.id}/refund`)
      .set("Authorization", sa.auth)
      .send({ amount: 900, reason: "Package refund" })
      .expect(200);
    const r = await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({
        professionalId: pr.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: at("09:00"),
        currency: "ETB",
        packageId: clientPackageId,
      });
    expect(r.body.error.code).toBe("PACKAGE_EMPTY");
  });
});
