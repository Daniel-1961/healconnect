// Shared setup for the organization booking, money and finishing tests (stages O5–O7).
import { eq } from "drizzle-orm";
import { db } from "../src/db";
import { bookings, organizationMembers, organizationStaff, organizations, users } from "../src/db/schema";
import { mockPayments } from "../src/providers/payments";
import { addisDate, addisInstant, createProfessional, request } from "./helpers";

export const SLUG = "tena-group";
export const day = () => addisDate(3);
export const at = (time: string, d = day()) => addisInstant(d, time);

/** A live organization: approved, paid, owner with two-step login, members on shift 09:00–13:00 every day. */
export async function liveOrg(memberCount = 2) {
  const owner = await createProfessional();
  await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, owner.user.id));
  const [org] = await db
    .insert(organizations)
    .values({
      slug: SLUG,
      name: "Tena Group",
      languages: ["am", "en"],
      ownerProfessionalId: owner.pro.id,
      status: "APPROVED",
      approvedAt: new Date(),
      paidUntil: new Date(Date.now() + 20 * 86400_000),
    })
    .returning();
  await db
    .insert(organizationStaff)
    .values({ organizationId: org!.id, userId: owner.user.id, role: "OWNER" });
  const members = [];
  for (let i = 0; i < memberCount; i++) {
    const p = await createProfessional();
    await db.insert(organizationMembers).values({
      organizationId: org!.id,
      professionalId: p.pro.id,
      status: "ACTIVE",
      respondedAt: new Date(),
    });
    await request()
      .put(`/org/calendar/members/${p.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send({
        shifts: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startTime: "09:00", endTime: "13:00" })),
      })
      .expect(200);
    members.push(p);
  }
  await request()
    .put("/org/fees")
    .set("Authorization", owner.auth)
    .send({ fees: [{ sessionType: "VIDEO", durationMinutes: 50, priceEtb: 900 }] })
    .expect(200);
  await request().put("/org/live").set("Authorization", owner.auth).send({ live: true }).expect(200);
  return { owner, org: org!, members };
}

export function book(auth: string, time = "10:00", extra: Record<string, unknown> = {}) {
  return request()
    .post(`/organizations/${SLUG}/bookings`)
    .set("Authorization", auth)
    .send({ sessionType: "VIDEO", durationMinutes: 50, startsAt: at(time), ...extra });
}

export async function pay(auth: string, bookingId: string) {
  const start = await request()
    .post("/payments/start")
    .set("Authorization", auth)
    .send({ bookingId })
    .expect(200);
  mockPayments.setOutcome(start.body.reference, "SUCCESSFUL");
  const { body, signature } = mockPayments.signedWebhook(start.body.reference, "SUCCESSFUL");
  await request()
    .post("/payments/webhook/mock")
    .set("Content-Type", "application/json")
    .set("x-mock-signature", signature)
    .send(body)
    .expect(200);
}

export async function bookAndPay(auth: string, time = "10:00") {
  const b = await book(auth, time).expect(201);
  await pay(auth, b.body.id);
  const [row] = await db.select().from(bookings).where(eq(bookings.id, b.body.id));
  return row!;
}
