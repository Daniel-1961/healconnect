// Prompt 20: sponsored sessions, sponsor reports without client data, discount codes.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  discountCodes,
  earningEntries,
  sponsorLedger,
  sponsors,
  sponsorshipApplications,
  users,
} from "../src/db/schema";
import { cancelBooking, completeBooking, expireHold } from "../src/features/booking/booking.service";
import { signAccessToken } from "../src/lib/jwt";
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

let day = 2;
const nextStart = () => addisInstant(addisDate(day++), "10:00");

/** Admin sets up a sponsor with money, a program and one professional; a client is approved. */
async function setup(opts: { subsidyPercent?: number; balance?: number; maxSessions?: number } = {}) {
  const admin = await createStaff("ADMIN");
  const pro = await createProfessional();
  const client = await createClient({ fullName: "Hidden Person" });
  const s = await request()
    .post("/admin/sponsors")
    .set("Authorization", admin.auth)
    .send({ name: "Hope NGO", kind: "NGO", contactEmail: "fund@hope.org" })
    .expect(201);
  if (opts.balance !== 0)
    await request()
      .post(`/admin/sponsors/${s.body.id}/top-up`)
      .set("Authorization", admin.auth)
      .send({ amountEtb: opts.balance ?? 5000, note: "Bank transfer ref 123" })
      .expect(200);
  const p = await request()
    .post(`/admin/sponsors/${s.body.id}/programs`)
    .set("Authorization", admin.auth)
    .send({
      name: "Students program",
      maxSessionsPerClient: opts.maxSessions ?? 4,
      subsidyPercent: opts.subsidyPercent ?? 100,
      eligibility: "University students",
    })
    .expect(201);
  await request()
    .put(`/admin/programs/${p.body.id}/professionals`)
    .set("Authorization", admin.auth)
    .send({ professionalIds: [pro.pro.id] })
    .expect(200);
  const app = await request()
    .post(`/sponsored-programs/${p.body.id}/apply`)
    .set("Authorization", client.auth)
    .send({ reason: "I am a student and cannot pay the full fee." })
    .expect(201);
  await request()
    .post(`/sponsorship-applications/${app.body.id}/decide`)
    .set("Authorization", admin.auth)
    .send({ approve: true })
    .expect(200);
  return {
    admin,
    pro,
    client,
    sponsorId: s.body.id as string,
    programId: p.body.id as string,
    appId: app.body.id as string,
  };
}

const book = (auth: string, body: Record<string, unknown>) =>
  request()
    .post("/bookings")
    .set("Authorization", auth)
    .send({ sessionType: "VIDEO", durationMinutes: 50, currency: "ETB", ...body });
const balance = async (id: string) =>
  (await db.select().from(sponsors).where(eq(sponsors.id, id)))[0]!.balanceEtb;

describe("sponsored sessions", () => {
  it("100% sponsored: free for the client, confirmed at once, money reserved and earnings on the full fee", async () => {
    const { pro, client, sponsorId, appId } = await setup();
    const res = await book(client.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      sponsorshipId: appId,
    }).expect(201);
    expect(res.body.status).toBe("CONFIRMED");
    expect(res.body.price).toBe(0);
    expect(await balance(sponsorId)).toBe(4000);
    const [app] = await db
      .select()
      .from(sponsorshipApplications)
      .where(eq(sponsorshipApplications.id, appId));
    expect(app!.sessionsUsed).toBe(1);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.body.id));
    expect(b!.kind).toBe("SPONSORED");
    expect(b!.sponsorAmount).toBe(1000);
    // Session happens: the professional earns their share of the full 1000 ETB
    await db
      .update(bookings)
      .set({ startsAt: new Date(Date.now() - 3 * 3600_000), endsAt: new Date(Date.now() - 2 * 3600_000) })
      .where(eq(bookings.id, b!.id));
    await completeBooking(b!.id);
    const [earn] = await db.select().from(earningEntries).where(eq(earningEntries.bookingId, b!.id));
    expect(earn!.amount).toBe(850);
  });

  it("50% sponsored: the client pays half; an expired hold gives the money and the session back", async () => {
    const { pro, client, sponsorId, appId } = await setup({ subsidyPercent: 50 });
    const res = await book(client.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      sponsorshipId: appId,
    }).expect(201);
    expect(res.body.status).toBe("HELD");
    expect(res.body.price).toBe(500);
    expect(await balance(sponsorId)).toBe(4500);
    await db
      .update(bookings)
      .set({ holdExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, res.body.id));
    expect(await expireHold(res.body.id)).toBe(true);
    expect(await balance(sponsorId)).toBe(5000);
    const [app] = await db
      .select()
      .from(sponsorshipApplications)
      .where(eq(sponsorshipApplications.id, appId));
    expect(app!.sessionsUsed).toBe(0);
    const ledger = await db.select().from(sponsorLedger).where(eq(sponsorLedger.bookingId, res.body.id));
    expect(ledger.map((l) => l.kind).sort()).toEqual(["RELEASE", "RESERVE"]);
  });

  it("a cancelled sponsored booking returns the money once", async () => {
    const { pro, client, sponsorId, appId } = await setup();
    const res = await book(client.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      sponsorshipId: appId,
    }).expect(201);
    await cancelBooking(res.body.id, client.user.id, "CLIENT");
    expect(await balance(sponsorId)).toBe(5000);
    await expect(cancelBooking(res.body.id, client.user.id, "CLIENT")).rejects.toThrow();
    expect(await balance(sponsorId)).toBe(5000);
  });

  it("enforces session limits, program professionals, ETB only, funds and no combining with codes", async () => {
    const { pro, client, appId, admin } = await setup({ maxSessions: 1, balance: 1500 });
    const other = await createProfessional();
    expect(
      (
        await book(client.auth, {
          professionalId: other.pro.id,
          startsAt: nextStart(),
          sponsorshipId: appId,
        }).expect(400)
      ).body.error.code,
    ).toBe("NOT_IN_PROGRAM");
    expect(
      (
        await book(client.auth, {
          professionalId: pro.pro.id,
          startsAt: nextStart(),
          sponsorshipId: appId,
          currency: "USD",
        }).expect(400)
      ).body.error.code,
    ).toBe("ETB_ONLY");
    await request()
      .post("/admin/discount-codes")
      .set("Authorization", admin.auth)
      .send({ code: "WELCOME10", percentOff: 10 })
      .expect(201);
    expect(
      (
        await book(client.auth, {
          professionalId: pro.pro.id,
          startsAt: nextStart(),
          sponsorshipId: appId,
          discountCode: "welcome10",
        }).expect(400)
      ).body.error.code,
    ).toBe("CANNOT_COMBINE");
    await book(client.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      sponsorshipId: appId,
    }).expect(201);
    expect(
      (
        await book(client.auth, {
          professionalId: pro.pro.id,
          startsAt: nextStart(),
          sponsorshipId: appId,
        }).expect(400)
      ).body.error.code,
    ).toBe("SPONSORED_SESSIONS_USED");
    // Someone else's approval cannot be used
    const stranger = await createClient();
    expect(
      (
        await book(stranger.auth, {
          professionalId: pro.pro.id,
          startsAt: nextStart(),
          sponsorshipId: appId,
        }).expect(400)
      ).body.error.code,
    ).toBe("NO_SPONSORSHIP");
  });

  it("refuses when the sponsor has no money left", async () => {
    const { pro, client, appId } = await setup({ balance: 0 });
    expect(
      (
        await book(client.auth, {
          professionalId: pro.pro.id,
          startsAt: nextStart(),
          sponsorshipId: appId,
        }).expect(409)
      ).body.error.code,
    ).toBe("SPONSOR_FUNDS_LOW");
  });
});

describe("sponsor portal and reports", () => {
  it("a sponsor sees only their applications and reports, never client names or ids", async () => {
    const { admin, pro, client, sponsorId, appId } = await setup();
    await request()
      .post(`/admin/sponsors/${sponsorId}/user`)
      .set("Authorization", admin.auth)
      .send({ email: "staff@hope.org", tempPassword: "TempPass123!" })
      .expect(201);
    const [u] = await db.select().from(users).where(eq(users.email, "staff@hope.org"));
    const sponsorAuth = `Bearer ${signAccessToken({ sub: u!.id, role: "SPONSOR" })}`;
    const login = await request()
      .post("/auth/login")
      .send({ email: "staff@hope.org", password: "TempPass123!" })
      .expect(200);
    expect(login.body.twoFactorSetupRequired).toBe(true);

    // Another sponsor's pending application is invisible
    const second = await setup();
    const pending = await request()
      .get("/sponsorship-applications")
      .set("Authorization", sponsorAuth)
      .expect(200);
    expect(pending.body).toHaveLength(0);
    const approved = await request()
      .get("/sponsorship-applications")
      .query({ status: "APPROVED" })
      .set("Authorization", sponsorAuth)
      .expect(200);
    expect(approved.body.map((a: { id: string }) => a.id)).toEqual([appId]);
    const text = JSON.stringify(approved.body);
    expect(text).not.toContain(client.client.id);
    expect(text).not.toContain(client.client.nickname);
    expect(text).not.toContain("Hidden Person");
    await request()
      .post(`/sponsorship-applications/${second.appId}/decide`)
      .set("Authorization", sponsorAuth)
      .send({ approve: false })
      .expect(404);

    const b = await book(client.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      sponsorshipId: appId,
    }).expect(201);
    await db
      .update(bookings)
      .set({ startsAt: new Date(Date.now() - 3 * 3600_000), endsAt: new Date(Date.now() - 2 * 3600_000) })
      .where(eq(bookings.id, b.body.id));
    await completeBooking(b.body.id);
    await book(client.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      sponsorshipId: appId,
    }).expect(201);
    const report = await request().get("/sponsor/report").set("Authorization", sponsorAuth).expect(200);
    expect(report.body.totals).toEqual({
      sessionsFunded: 1,
      amountUsedEtb: 1000,
      upcomingSessions: 1,
      reservedEtb: 1000,
    });
    expect(report.body.approvedClients).toBe(1);
    const reportText = JSON.stringify(report.body);
    for (const secret of [
      client.client.id,
      client.client.nickname,
      "Hidden Person",
      pro.pro.id,
      pro.pro.fullName,
    ])
      expect(reportText).not.toContain(secret);
    const me = await request().get("/sponsor/me").set("Authorization", sponsorAuth).expect(200);
    expect(me.body.balanceEtb).toBe(3000);
    await request().get("/admin/sponsors").set("Authorization", sponsorAuth).expect(403);
  });

  it("clients see their sponsorships and get a discreet notification", async () => {
    const { client, programId } = await setup();
    const mine = await request().get("/me/sponsorships").set("Authorization", client.auth).expect(200);
    expect(mine.body[0]).toMatchObject({
      programId,
      status: "APPROVED",
      sessionsUsed: 0,
      maxSessions: 4,
      subsidyPercent: 100,
    });
    expect(mine.body[0].professionalIds).toHaveLength(1);
    await request()
      .post(`/sponsored-programs/${programId}/apply`)
      .set("Authorization", client.auth)
      .send({ reason: "Applying a second time here." })
      .expect(409);
  });
});

describe("discount codes", () => {
  it("percent and ETB codes lower the price; uses are counted and released on expiry", async () => {
    const admin = await createStaff("ADMIN");
    const pro = await createProfessional({ acceptsAbroad: true });
    const c = await createClient();
    await request()
      .post("/admin/discount-codes")
      .set("Authorization", admin.auth)
      .send({ code: "half", percentOff: 50, amountOffEtb: 100 })
      .expect(400);
    await request()
      .post("/admin/discount-codes")
      .set("Authorization", admin.auth)
      .send({ code: "SAVE200", amountOffEtb: 200, maxUses: 1 })
      .expect(201);
    await request()
      .post("/admin/discount-codes")
      .set("Authorization", admin.auth)
      .send({ code: "TEN", percentOff: 10 })
      .expect(201);

    const preview = await request()
      .post("/discount-codes/check")
      .set("Authorization", c.auth)
      .send({
        code: "save200",
        professionalId: pro.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        currency: "ETB",
      })
      .expect(200);
    expect(preview.body).toEqual({ code: "SAVE200", discount: 200, price: 800 });
    const usd = await book(c.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      discountCode: "TEN",
      currency: "USD",
    }).expect(201);
    expect(usd.body.price).toBe(22); // 25 USD - 10% = 2.5 off, rounded up in the client's favour
    expect(
      (
        await book(c.auth, {
          professionalId: pro.pro.id,
          startsAt: nextStart(),
          discountCode: "SAVE200",
          currency: "USD",
        }).expect(400)
      ).body.error.code,
    ).toBe("CODE_ETB_ONLY");

    const b = await book(c.auth, {
      professionalId: pro.pro.id,
      startsAt: nextStart(),
      discountCode: "save200",
    }).expect(201);
    expect(b.body.price).toBe(800);
    expect(
      (
        await book(c.auth, {
          professionalId: pro.pro.id,
          startsAt: nextStart(),
          discountCode: "SAVE200",
        }).expect(400)
      ).body.error.code,
    ).toBe("CODE_USED_UP");
    await db
      .update(bookings)
      .set({ holdExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, b.body.id));
    await expireHold(b.body.id);
    const [d] = await db.select().from(discountCodes).where(eq(discountCodes.code, "SAVE200"));
    expect(d!.usedCount).toBe(0);
    await book(c.auth, { professionalId: pro.pro.id, startsAt: nextStart(), discountCode: "SAVE200" }).expect(
      201,
    );
  });

  it("expired or inactive codes are refused", async () => {
    const admin = await createStaff("ADMIN");
    const pro = await createProfessional();
    const c = await createClient();
    const old = await request()
      .post("/admin/discount-codes")
      .set("Authorization", admin.auth)
      .send({ code: "OLD", percentOff: 20, expiresAt: new Date(Date.now() - 86_400_000).toISOString() })
      .expect(201);
    expect(
      (
        await book(c.auth, { professionalId: pro.pro.id, startsAt: nextStart(), discountCode: "OLD" }).expect(
          400,
        )
      ).body.error.code,
    ).toBe("CODE_EXPIRED");
    await request()
      .patch(`/admin/discount-codes/${old.body.id}`)
      .set("Authorization", admin.auth)
      .send({ expiresAt: null, isActive: false })
      .expect(200);
    expect(
      (
        await book(c.auth, { professionalId: pro.pro.id, startsAt: nextStart(), discountCode: "OLD" }).expect(
          400,
        )
      ).body.error.code,
    ).toBe("CODE_INVALID");
  });
});
