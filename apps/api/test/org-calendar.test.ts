// Organizations, stage O4: shifts, closed days, prices, going live, public page and free times.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { organizationMembers, organizationStaff, organizations, timeOff, users } from "../src/db/schema";
import { addDays, addisDateOf } from "../src/features/scheduling/slots";
import { addisDate, addisInstant, createClient, createProfessional, request, resetDb } from "./helpers";

beforeEach(resetDb);

const ALL_WEEK = [0, 1, 2, 3, 4, 5, 6];
const FEES = { fees: [{ sessionType: "VIDEO", durationMinutes: 50, priceEtb: 900 }] };

/** An approved, paid organization whose owner has two-step login, with members already accepted. */
async function readyOrg(memberCount = 1) {
  const owner = await createProfessional();
  await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, owner.user.id));
  const [org] = await db
    .insert(organizations)
    .values({
      slug: "tena-group",
      name: "Tena Group",
      description: "Online counseling in Amharic and English by licensed professionals.",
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
    await db
      .insert(organizationMembers)
      .values({
        organizationId: org!.id,
        professionalId: p.pro.id,
        status: "ACTIVE",
        respondedAt: new Date(),
      });
    members.push(p);
  }
  return { owner, org: org!, members };
}

const shifts = (start: string, end: string) => ({
  shifts: ALL_WEEK.map((weekday) => ({ weekday, startTime: start, endTime: end })),
});

describe("calendar and prices (O4)", () => {
  it("shifts only for active members, without overlaps; closed days; online prices only", async () => {
    const { owner, members } = await readyOrg();
    const outsider = await createProfessional();
    const notMember = await request()
      .put(`/org/calendar/members/${outsider.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send(shifts("09:00", "12:00"))
      .expect(404);
    expect(notMember.body.error.code).toBe("NOT_A_MEMBER");
    await request()
      .put(`/org/calendar/members/${members[0]!.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send({
        shifts: [
          { weekday: 1, startTime: "09:00", endTime: "12:00" },
          { weekday: 1, startTime: "11:00", endTime: "13:00" },
        ],
      })
      .expect(400);
    const cal = await request()
      .put(`/org/calendar/members/${members[0]!.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send(shifts("09:00", "12:00"))
      .expect(200);
    expect(cal.body.members[0].shifts).toHaveLength(7);

    const closed = await request()
      .post("/org/calendar/closures")
      .set("Authorization", owner.auth)
      .send({ startDate: addisDate(2), endDate: addisDate(3), reason: "Holiday" })
      .expect(201);
    expect(closed.body.closures).toHaveLength(1);

    await request()
      .put("/org/fees")
      .set("Authorization", owner.auth)
      .send({ fees: [{ sessionType: "IN_PERSON", durationMinutes: 50, priceEtb: 900 }] })
      .expect(400);
    await request()
      .put("/org/fees")
      .set("Authorization", owner.auth)
      .send({ fees: [FEES.fees[0], FEES.fees[0]] })
      .expect(400);
    const fees = await request().put("/org/fees").set("Authorization", owner.auth).send(FEES).expect(200);
    expect(fees.body).toEqual(FEES.fees);

    // The member sees their shifts in their own portal
    const mine = await request().get("/pro/organizations").set("Authorization", members[0]!.auth).expect(200);
    expect(mine.body[0].shifts).toHaveLength(7);
    // Leaving removes them
    await request()
      .post(`/pro/organizations/${mine.body[0].id}/leave`)
      .set("Authorization", members[0]!.auth)
      .expect(200);
    const after = await request().get("/org/calendar").set("Authorization", owner.auth).expect(200);
    expect(after.body.members).toEqual([]);
  });
});

describe("going live and the public page (O4)", () => {
  it("lists what is missing, goes live when ready, and hides again when paused or offline", async () => {
    const { owner, org, members } = await readyOrg();
    const before = await request().get("/org/live").set("Authorization", owner.auth).expect(200);
    expect(before.body).toMatchObject({ isLive: false, missing: ["shifts", "fees"] });
    const refused = await request()
      .put("/org/live")
      .set("Authorization", owner.auth)
      .send({ live: true })
      .expect(409);
    expect(refused.body.error.code).toBe("ORG_NOT_READY");
    await request().get("/organizations/tena-group").expect(404);

    await request()
      .put(`/org/calendar/members/${members[0]!.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send(shifts("09:00", "12:00"))
      .expect(200);
    await request().put("/org/fees").set("Authorization", owner.auth).send(FEES).expect(200);
    const live = await request()
      .put("/org/live")
      .set("Authorization", owner.auth)
      .send({ live: true })
      .expect(200);
    expect(live.body).toMatchObject({ isLive: true, missing: [] });

    const page = await request().get("/organizations/tena-group").expect(200);
    expect(page.body).toMatchObject({
      name: "Tena Group",
      fromPriceEtb: 900,
      sessionTypes: ["VIDEO"],
      memberCount: 1,
      fees: FEES.fees,
    });
    expect(page.body.nextAvailable).not.toBeNull();
    // Members stay private on the public page
    expect(JSON.stringify(page.body)).not.toContain(members[0]!.pro.fullName);
    const list = await request().get("/organizations?language=am").expect(200);
    expect(list.body.items.map((o: { slug: string }) => o.slug)).toEqual(["tena-group"]);
    expect((await request().get("/organizations?language=om")).body.items).toEqual([]);
    expect((await request().get("/organizations?q=tena")).body.total).toBe(1);

    // Paused for an unpaid invoice: hidden
    await db.update(organizations).set({ pausedAt: new Date() }).where(eq(organizations.id, org.id));
    await request().get("/organizations/tena-group").expect(404);
    expect((await request().get("/organizations")).body.items).toEqual([]);
    await db.update(organizations).set({ pausedAt: null }).where(eq(organizations.id, org.id));
    // Only the owner switches it
    const c = await createClient();
    await request().put("/org/live").set("Authorization", c.auth).send({ live: false }).expect(403);
    await request().put("/org/live").set("Authorization", owner.auth).send({ live: false }).expect(200);
    await request().get("/organizations/tena-group").expect(404);
  });

  it("an owner or manager without two-step login blocks going live", async () => {
    const { owner, members } = await readyOrg();
    await db.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, owner.user.id));
    await request()
      .put(`/org/calendar/members/${members[0]!.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send(shifts("09:00", "12:00"))
      .expect(200);
    await request().put("/org/fees").set("Authorization", owner.auth).send(FEES).expect(200);
    const r = await request().get("/org/live").set("Authorization", owner.auth).expect(200);
    expect(r.body.missing).toEqual(["ownerTwoStep"]);
  });
});

describe("free times (O4)", () => {
  it("a time is free when any member on shift is free; closed days and time off count", async () => {
    const { owner, members } = await readyOrg(2);
    const [a, b] = members;
    await request()
      .put(`/org/calendar/members/${a!.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send(shifts("09:00", "11:00"))
      .expect(200);
    await request()
      .put(`/org/calendar/members/${b!.pro.id}/shifts`)
      .set("Authorization", owner.auth)
      .send(shifts("10:00", "12:00"))
      .expect(200);
    await request().put("/org/fees").set("Authorization", owner.auth).send(FEES).expect(200);
    await request().put("/org/live").set("Authorization", owner.auth).send({ live: true }).expect(200);

    const day = addisDate(3);
    const times = async () => {
      const r = await request()
        .get(`/organizations/tena-group/slots?from=${day}&days=1&durationMinutes=50`)
        .expect(200);
      return r.body.days[0].slots.map((s: { startsAt: string }) => s.startsAt);
    };
    // A: 09:00 and 10:00; B: 10:00 and 11:00. The shared 10:00 shows once.
    expect(await times()).toEqual([
      addisInstant(day, "09:00"),
      addisInstant(day, "10:00"),
      addisInstant(day, "11:00"),
    ]);

    // A on time off that day: only B's time is left
    await db.insert(timeOff).values({ professionalId: a!.pro.id, startDate: day, endDate: day });
    expect(await times()).toEqual([addisInstant(day, "10:00"), addisInstant(day, "11:00")]);

    // B busy with their own client at 10:00: only 11:00 is left
    const c = await createClient();
    await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({
        professionalId: b!.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: addisInstant(day, "10:00"),
        currency: "ETB",
      })
      .expect(201);
    expect(await times()).toEqual([addisInstant(day, "11:00")]);

    // A closed day empties everything; an unknown length is refused
    const next = addDays(day, 1);
    await request()
      .post("/org/calendar/closures")
      .set("Authorization", owner.auth)
      .send({ startDate: next, endDate: next })
      .expect(201);
    const closed = await request()
      .get(`/organizations/tena-group/slots?from=${next}&days=1&durationMinutes=50`)
      .expect(200);
    expect(closed.body.days[0].slots).toEqual([]);
    const bad = await request()
      .get(`/organizations/tena-group/slots?from=${next}&days=1&durationMinutes=30`)
      .expect(400);
    expect(bad.body.error.code).toBe("DURATION_NOT_OFFERED");
    expect(addisDateOf(new Date(addisInstant(day, "09:00")))).toBe(day);
  });
});
