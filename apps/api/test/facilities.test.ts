// Prompt 18: partner facilities, OPD hours, facility admins, international second opinions (FR-23).
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  documentPermissions,
  documents,
  facilityAdmins,
  facilityProfessionals,
  opdSchedules,
  partnerFacilities,
  users,
} from "../src/db/schema";
import { signAccessToken } from "../src/lib/jwt";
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

let n = 0;
async function facility(opts: Partial<typeof partnerFacilities.$inferInsert> = {}) {
  n++;
  const [f] = await db
    .insert(partnerFacilities)
    .values({
      slug: `fac-${n}`,
      name: `Facility ${n}`,
      address: `Piassa, Addis Ababa ${n}`,
      city: "Addis Ababa",
      phone: "+251111234567",
      services: ["OPD", "Psychiatry"],
      ...opts,
    })
    .returning();
  return f!;
}

async function facilityAdmin(facilityId: string) {
  const s = await createStaff("ADMIN");
  await db.update(users).set({ role: "FACILITY_ADMIN" }).where(eq(users.id, s.user.id));
  await db.insert(facilityAdmins).values({ userId: s.user.id, facilityId });
  return { ...s, auth: `Bearer ${signAccessToken({ sub: s.user.id, role: "FACILITY_ADMIN" })}` };
}

async function payWebhook(reference: string) {
  mockPayments.setOutcome(reference, "SUCCESSFUL");
  const { body, signature } = mockPayments.signedWebhook(reference, "SUCCESSFUL", `evt-${reference}`);
  return request()
    .post("/payments/webhook/mock")
    .set("Content-Type", "application/json")
    .set("x-mock-signature", signature)
    .send(body)
    .expect(200);
}

describe("public facility pages (FR-23)", () => {
  it("lists active facilities with approved staff and OPD hours only", async () => {
    const f = await facility();
    await facility({ isActive: false, slug: "closed-one" });
    const ok = await createProfessional();
    const pending = await createProfessional({ status: "PENDING_REVIEW" });
    await db.insert(facilityProfessionals).values([
      { facilityId: f.id, professionalId: ok.pro.id },
      { facilityId: f.id, professionalId: pending.pro.id },
    ]);
    await db
      .insert(opdSchedules)
      .values({
        facilityId: f.id,
        professionalId: ok.pro.id,
        weekday: 2,
        startTime: "08:30",
        endTime: "12:30",
      });
    const list = await request().get("/facilities").expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].staffCount).toBe(1);
    const detail = await request().get(`/facilities/${f.slug}`).expect(200);
    expect(detail.body.staff.map((s: { id: string }) => s.id)).toEqual([ok.pro.id]);
    expect(detail.body.opd).toEqual([
      { professionalId: ok.pro.id, weekday: 2, startTime: "08:30", endTime: "12:30" },
    ]);
    await request().get("/facilities/closed-one").expect(404);
  });
});

describe("booking at a facility", () => {
  it("uses OPD hours for slots, and shows the facility address and phone after payment", async () => {
    const f = await facility();
    const p = await createProfessional();
    const c = await createClient();
    await db.insert(facilityProfessionals).values({ facilityId: f.id, professionalId: p.pro.id });
    const day = addisDate(3);
    const weekday = new Date(`${day}T12:00:00+03:00`).getUTCDay();
    await db
      .insert(opdSchedules)
      .values({ facilityId: f.id, professionalId: p.pro.id, weekday, startTime: "08:00", endTime: "10:00" });

    const slots = await request()
      .get(`/professionals/${p.pro.id}/slots`)
      .query({ from: day, days: 1, durationMinutes: 50, facilityId: f.id })
      .expect(200);
    const times = slots.body.days[0].slots.map((s: { startsAt: string }) => s.startsAt);
    expect(times).toContain(addisInstant(day, "08:00"));
    expect(times).not.toContain(addisInstant(day, "14:00"));

    const base = {
      professionalId: p.pro.id,
      sessionType: "IN_PERSON",
      durationMinutes: 50,
      currency: "ETB",
      facilityId: f.id,
    };
    // Outside OPD hours: refused even though the professional is normally free at 14:00
    await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({ ...base, startsAt: addisInstant(day, "14:00") })
      .expect(409);
    const b = await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({ ...base, startsAt: addisInstant(day, "08:00") })
      .expect(201);
    expect(b.body.contact).toBeNull();
    const pay = await request()
      .post("/payments/start")
      .set("Authorization", c.auth)
      .send({ bookingId: b.body.id })
      .expect(200);
    await payWebhook(pay.body.reference);
    const after = await request().get(`/bookings/${b.body.id}`).set("Authorization", c.auth).expect(200);
    expect(after.body.contact.clinicAddress).toBe(f.address);
    expect(after.body.contact.clinicPhone).toBe(f.phone);
  });

  it("refuses professionals who do not work there, and video unless the facility offers video follow-ups", async () => {
    const f = await facility();
    const p = await createProfessional();
    const c = await createClient();
    const day = addisDate(3);
    const body = {
      professionalId: p.pro.id,
      sessionType: "VIDEO",
      durationMinutes: 50,
      currency: "ETB",
      facilityId: f.id,
      startsAt: addisInstant(day, "10:00"),
    };
    const r1 = await request().post("/bookings").set("Authorization", c.auth).send(body).expect(400);
    expect(r1.body.error.code).toBe("NOT_AT_FACILITY");
    await db.insert(facilityProfessionals).values({ facilityId: f.id, professionalId: p.pro.id });
    const r2 = await request().post("/bookings").set("Authorization", c.auth).send(body).expect(400);
    expect(r2.body.error.code).toBe("IN_PERSON_ONLY");
    await db
      .update(partnerFacilities)
      .set({ offersVideoFollowUp: true })
      .where(eq(partnerFacilities.id, f.id));
    const ok = await request().post("/bookings").set("Authorization", c.auth).send(body).expect(201);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, ok.body.id));
    expect(row!.facilityId).toBe(f.id);
  });

  it("international partner: USD only, online only, shared document required, booked as a second opinion", async () => {
    const f = await facility({ isInternational: true, city: "Nairobi" });
    const p = await createProfessional();
    const c = await createClient();
    await db.insert(facilityProfessionals).values({ facilityId: f.id, professionalId: p.pro.id });
    const body = {
      professionalId: p.pro.id,
      sessionType: "VIDEO",
      durationMinutes: 50,
      facilityId: f.id,
      startsAt: addisInstant(addisDate(3), "10:00"),
    };
    expect(
      (
        await request()
          .post("/bookings")
          .set("Authorization", c.auth)
          .send({ ...body, currency: "ETB" })
          .expect(400)
      ).body.error.code,
    ).toBe("USD_ONLY");
    expect(
      (
        await request()
          .post("/bookings")
          .set("Authorization", c.auth)
          .send({ ...body, currency: "USD", sessionType: "IN_PERSON" })
          .expect(400)
      ).body.error.code,
    ).toBe("ONLINE_ONLY");
    expect(
      (
        await request()
          .post("/bookings")
          .set("Authorization", c.auth)
          .send({ ...body, currency: "USD" })
          .expect(400)
      ).body.error.code,
    ).toBe("NO_SHARED_DOCUMENTS");
    const [d] = await db
      .insert(documents)
      .values({
        ownerClientId: c.client.id,
        kind: "DIAGNOSIS",
        fileName: "report.pdf",
        mimeType: "application/pdf",
        sizeBytes: 100,
        storageKey: `k-${Date.now()}`,
        scanStatus: "CLEAN",
      })
      .returning();
    await db.insert(documentPermissions).values({ documentId: d!.id, professionalId: p.pro.id });
    const ok = await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({ ...body, currency: "USD" })
      .expect(201);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, ok.body.id));
    expect(row!.kind).toBe("SECOND_OPINION");
    expect(row!.currency).toBe("USD");
    expect(row!.price).toBe(25);
  });
});

describe("facility admin", () => {
  it("manages staff and OPD hours of their own facility only", async () => {
    const f = await facility();
    const other = await facility();
    const fa = await facilityAdmin(f.id);
    const p = await createProfessional();
    const pending = await createProfessional({ status: "PENDING_REVIEW" });
    await request()
      .post("/facility/staff")
      .set("Authorization", fa.auth)
      .send({ identifier: p.user.email })
      .expect(201);
    await request()
      .post("/facility/staff")
      .set("Authorization", fa.auth)
      .send({ identifier: pending.pro.slug })
      .expect(404);
    await request()
      .put(`/facility/opd/${p.pro.id}`)
      .set("Authorization", fa.auth)
      .send({ hours: [{ weekday: 1, startTime: "09:00", endTime: "12:00" }] })
      .expect(200);
    await request()
      .put(`/facility/opd/${p.pro.id}`)
      .set("Authorization", fa.auth)
      .send({ hours: [{ weekday: 1, startTime: "12:00", endTime: "09:00" }] })
      .expect(400);
    const me = await request().get("/facility/me").set("Authorization", fa.auth).expect(200);
    expect(me.body.id).toBe(f.id);
    expect(me.body.staff).toHaveLength(1);
    expect(me.body.opd).toHaveLength(1);
    // Cannot touch another facility's staff
    const p2 = await createProfessional();
    await db.insert(facilityProfessionals).values({ facilityId: other.id, professionalId: p2.pro.id });
    await request()
      .put(`/facility/opd/${p2.pro.id}`)
      .set("Authorization", fa.auth)
      .send({ hours: [] })
      .expect(404);
    await request()
      .patch("/facility/me")
      .set("Authorization", fa.auth)
      .send({ services: ["OPD", "Child psychiatry"], name: "Hacked" })
      .expect(200);
    const [after] = await db.select().from(partnerFacilities).where(eq(partnerFacilities.id, f.id));
    expect(after!.services).toEqual(["OPD", "Child psychiatry"]);
    expect(after!.name).toBe(f.name);
  });

  it("sees bookings at their facility with nicknames only", async () => {
    const f = await facility();
    const other = await facility();
    const fa = await facilityAdmin(f.id);
    const p = await createProfessional();
    const c = await createClient({ fullName: "Secret Name" });
    await db.insert(facilityProfessionals).values([
      { facilityId: f.id, professionalId: p.pro.id },
      { facilityId: other.id, professionalId: p.pro.id },
    ]);
    const day = addisDate(3);
    const base = { professionalId: p.pro.id, sessionType: "IN_PERSON", durationMinutes: 50, currency: "ETB" };
    const mine = await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({ ...base, facilityId: f.id, startsAt: addisInstant(day, "10:00") })
      .expect(201);
    await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({ ...base, facilityId: other.id, startsAt: addisInstant(day, "13:00") })
      .expect(201);
    await db.update(bookings).set({ status: "CONFIRMED" });
    const list = await request().get("/facility/bookings").set("Authorization", fa.auth).expect(200);
    expect(list.body.map((b: { id: string }) => b.id)).toEqual([mine.body.id]);
    expect(list.body[0].client).toBe(c.client.nickname);
    expect(JSON.stringify(list.body)).not.toContain("Secret Name");
  });

  it("only facility admins reach the facility tools; they must use two-step login", async () => {
    const c = await createClient();
    await request().get("/facility/me").set("Authorization", c.auth).expect(403);
    const f = await facility();
    const admin = await createStaff("ADMIN");
    await request()
      .post(`/admin/facilities/${f.id}/admins`)
      .set("Authorization", admin.auth)
      .send({ email: "opd@hospital.et", tempPassword: "TempPass123!" })
      .expect(201);
    const login = await request()
      .post("/auth/login")
      .send({ email: "opd@hospital.et", password: "TempPass123!" })
      .expect(200);
    expect(login.body.twoFactorSetupRequired).toBe(true);
    expect(login.body.accessToken).toBeUndefined();
  });

  it("platform admins create and update facilities; agents cannot", async () => {
    const admin = await createStaff("ADMIN");
    const agent = await createStaff("SUPPORT_AGENT");
    const body = {
      name: "St. Amanuel Hospital",
      slug: "st-amanuel",
      address: "Gulele, Addis Ababa",
      city: "Addis Ababa",
      phone: "+251111550000",
      services: ["Psychiatry OPD"],
    };
    await request().post("/admin/facilities").set("Authorization", agent.auth).send(body).expect(403);
    const res = await request()
      .post("/admin/facilities")
      .set("Authorization", admin.auth)
      .send(body)
      .expect(201);
    await request().post("/admin/facilities").set("Authorization", admin.auth).send(body).expect(409);
    await request()
      .patch(`/admin/facilities/${res.body.id}`)
      .set("Authorization", admin.auth)
      .send({ offersVideoFollowUp: true })
      .expect(200);
    const list = await request().get("/admin/facilities").set("Authorization", admin.auth).expect(200);
    expect(list.body[0].offersVideoFollowUp).toBe(true);
  });
});

describe("documents for international second opinions", () => {
  it("clients can share with international partner staff without a past booking, but not with other professionals", async () => {
    const intl = await facility({ isInternational: true });
    const p = await createProfessional();
    const stranger = await createProfessional();
    const c = await createClient();
    await db.insert(facilityProfessionals).values({ facilityId: intl.id, professionalId: p.pro.id });
    const [d] = await db
      .insert(documents)
      .values({
        ownerClientId: c.client.id,
        kind: "DIAGNOSIS",
        fileName: "r.pdf",
        mimeType: "application/pdf",
        sizeBytes: 10,
        storageKey: `k2-${Date.now()}`,
        scanStatus: "CLEAN",
      })
      .returning();
    await request()
      .put(`/documents/${d!.id}/share/${stranger.pro.id}`)
      .set("Authorization", c.auth)
      .expect(400);
    await request().put(`/documents/${d!.id}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    const list = await request()
      .get("/documents")
      .query({ with: p.pro.id })
      .set("Authorization", c.auth)
      .expect(200);
    expect(list.body.professionals.map((x: { id: string }) => x.id)).toContain(p.pro.id);
    const notIntl = await request()
      .get("/documents")
      .query({ with: stranger.pro.id })
      .set("Authorization", c.auth)
      .expect(200);
    expect(notIntl.body.professionals.map((x: { id: string }) => x.id)).not.toContain(stranger.pro.id);
  });
});
