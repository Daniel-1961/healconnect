// Organizations, stage O5: booking an organization, the provisional hold, confirm, reassign, the deadline,
// cancel and reschedule. Managers never see who the client is; members are never double-booked.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  earningEntries,
  notifications,
  organizations,
  paymentTransactions,
  timeSlots,
} from "../src/db/schema";
import { completeBooking } from "../src/features/booking/booking.service";
import { assignDeadlineFor, assignDeadlinePassed } from "../src/features/organizations/org-booking.service";
import { addisDate, createClient, createProfessional, request, resetDb } from "./helpers";
import { SLUG, at, book, bookAndPay, liveOrg, pay } from "./org-helpers";

beforeEach(resetDb);

const proBookings = async (auth: string) =>
  (await request().get("/pro/bookings").set("Authorization", auth).expect(200)).body as { id: string }[];

describe("booking an organization (O5)", () => {
  it("holds the least busy free member and names nobody until the organization confirms", async () => {
    const { owner, members } = await liveOrg();
    const c = await createClient();
    const held = await book(c.auth, "10:00", { clientNote: "About my sleep" }).expect(201);
    expect(held.body).toMatchObject({
      status: "HELD",
      price: 900,
      currency: "ETB",
      assignment: "PROVISIONAL",
      organization: { slug: SLUG, name: "Tena Group" },
      professional: { id: "", fullName: "Tena Group", photoUrl: null },
    });
    // Unpaid: nothing for the staff yet
    expect((await request().get("/org/bookings").set("Authorization", owner.auth).expect(200)).body).toEqual(
      [],
    );

    await pay(c.auth, held.body.id);
    const mine = await request().get(`/bookings/${held.body.id}`).set("Authorization", c.auth).expect(200);
    expect(mine.body).toMatchObject({ status: "CONFIRMED", assignment: "PROVISIONAL" });
    expect(mine.body.professional.fullName).toBe("Tena Group");
    expect(mine.body.canUnlockContact).toBe(false);

    const [row] = await db.select().from(bookings).where(eq(bookings.id, held.body.id));
    const holder = members.find((m) => m.pro.id === row!.professionalId)!;
    const other = members.find((m) => m.pro.id !== row!.professionalId)!;
    // The held member does not see it yet
    expect(await proBookings(holder.auth)).toEqual([]);
    await request().get(`/pro/bookings/${row!.id}`).set("Authorization", holder.auth).expect(404);

    // The staff see the time, kind and language, and who is held: never the client
    const staff = await request().get("/org/bookings").set("Authorization", owner.auth).expect(200);
    expect(staff.body).toHaveLength(1);
    expect(staff.body[0]).toMatchObject({
      id: row!.id,
      sessionType: "VIDEO",
      durationMinutes: 50,
      language: "en",
      assignment: "PROVISIONAL",
      member: { professionalId: holder.pro.id },
      canChange: true,
    });
    const text = JSON.stringify(staff.body);
    expect(text).not.toContain(c.client.nickname);
    expect(text).not.toContain(c.client.fullName!);
    expect(text).not.toContain("sleep");

    // The same time again goes to the other member; then the time is full
    const c2 = await createClient();
    const second = await bookAndPay(c2.auth, "10:00");
    expect(second.professionalId).toBe(other.pro.id);
    const c3 = await createClient();
    const full = await book(c3.auth, "10:00").expect(409);
    expect(["SLOT_UNAVAILABLE", "SLOT_TAKEN"]).toContain(full.body.error.code);

    // Confirmed: the member sees it and the client learns the name
    await request().post(`/org/bookings/${row!.id}/confirm`).set("Authorization", owner.auth).expect(200);
    expect((await proBookings(holder.auth)).map((b) => b.id)).toEqual([row!.id]);
    const named = await request().get(`/bookings/${row!.id}`).set("Authorization", c.auth).expect(200);
    expect(named.body.professional.id).toBe(holder.pro.id);
    expect(named.body.assignment).toBe("CONFIRMED");
    const told = await db.select().from(notifications).where(eq(notifications.userId, holder.user.id));
    expect(told.map((n) => n.event)).toContain("org_session_assigned");
  });

  it("refuses times off the calendar, lengths not offered, and paused organizations", async () => {
    const { org } = await liveOrg(1);
    const c = await createClient();
    await book(c.auth, "15:00").expect(409); // outside every shift
    const len = await book(c.auth, "10:00", { durationMinutes: 30 }).expect(400);
    expect(len.body.error.code).toBe("NO_FEE");
    await book(c.auth, "10:00", { sessionType: "IN_PERSON" }).expect(400);
    await db.update(organizations).set({ pausedAt: new Date() }).where(eq(organizations.id, org.id));
    const paused = await book(c.auth, "10:00").expect(404);
    expect(paused.body.error.code).toBe("ORG_NOT_FOUND");
  });

  it("a member's own clients and organization sessions never overlap", async () => {
    const { members } = await liveOrg(1);
    const m = members[0]!;
    // The member's private client takes 10:00 in their own calendar
    const own = await createClient();
    await request()
      .post("/bookings")
      .set("Authorization", own.auth)
      .send({
        professionalId: m.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: at("10:00"),
        currency: "ETB",
      })
      .expect(201);
    const c = await createClient();
    await book(c.auth, "10:00").expect(409);
    // And an organization hold blocks the member's own calendar
    await book(c.auth, "11:00").expect(201);
    const own2 = await createClient();
    await request()
      .post("/bookings")
      .set("Authorization", own2.auth)
      .send({
        professionalId: m.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: at("11:00"),
        currency: "ETB",
      })
      .expect(409);
  });
});

describe("assignment (O5)", () => {
  it("reassigning moves the time slot to the new member in one step", async () => {
    const { owner, members } = await liveOrg();
    const c = await createClient();
    const b = await bookAndPay(c.auth, "11:00");
    const from = members.find((m) => m.pro.id === b.professionalId)!;
    const to = members.find((m) => m.pro.id !== b.professionalId)!;

    const cands = await request()
      .get(`/org/bookings/${b.id}/candidates`)
      .set("Authorization", owner.auth)
      .expect(200);
    expect(cands.body.map((x: { professionalId: string }) => x.professionalId).sort()).toEqual(
      [from.pro.id, to.pro.id].sort(),
    );
    const outsider = await createProfessional();
    const bad = await request()
      .post(`/org/bookings/${b.id}/reassign`)
      .set("Authorization", owner.auth)
      .send({ professionalId: outsider.pro.id })
      .expect(409);
    expect(bad.body.error.code).toBe("MEMBER_NOT_FREE");

    const moved = await request()
      .post(`/org/bookings/${b.id}/reassign`)
      .set("Authorization", owner.auth)
      .send({ professionalId: to.pro.id })
      .expect(200);
    expect(moved.body).toMatchObject({ assignment: "CONFIRMED", member: { professionalId: to.pro.id } });
    const [slot] = await db.select().from(timeSlots).where(eq(timeSlots.bookingId, b.id));
    expect(slot!.professionalId).toBe(to.pro.id);
    expect((await proBookings(to.auth)).map((x) => x.id)).toEqual([b.id]);
    expect(await proBookings(from.auth)).toEqual([]);

    // The first member's time is free again; the new member's is not
    const own = await createClient();
    const free = (pid: string) =>
      request()
        .post("/bookings")
        .set("Authorization", own.auth)
        .send({
          professionalId: pid,
          sessionType: "VIDEO",
          durationMinutes: 50,
          startsAt: at("11:00"),
          currency: "ETB",
        });
    await free(to.pro.id).expect(409);
    await free(from.pro.id).expect(201);
  });

  it("confirms the held member automatically at the deadline", async () => {
    const { owner } = await liveOrg(1);
    const c = await createClient();
    const b = await bookAndPay(c.auth, "10:00");
    expect(b.assignmentStatus).toBe("PROVISIONAL");
    expect(b.assignDeadline).not.toBeNull();
    expect(await assignDeadlinePassed(b.id)).toBe(false); // not yet
    await db
      .update(bookings)
      .set({ assignDeadline: new Date(Date.now() - 1000) })
      .where(eq(bookings.id, b.id));
    expect(await assignDeadlinePassed(b.id)).toBe(true);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(row).toMatchObject({ assignmentStatus: "CONFIRMED", assignedBy: null, assignDeadline: null });
    const told = await db.select().from(notifications).where(eq(notifications.userId, owner.user.id));
    expect(told.map((n) => n.event)).toEqual(
      expect.arrayContaining(["org_booking_to_assign", "org_booking_auto_confirmed"]),
    );
  });

  it("deadline: 12 hours after payment, at the latest an hour before; at once when the start is near", () => {
    const now = new Date("2026-12-20T06:00:00Z");
    const h = 3_600_000;
    expect(assignDeadlineFor(new Date(now.getTime() + 3 * 86400_000), now)).toEqual(
      new Date(now.getTime() + 12 * h),
    );
    expect(assignDeadlineFor(new Date(now.getTime() + 5 * h), now)).toEqual(new Date(now.getTime() + 4 * h));
    expect(assignDeadlineFor(new Date(now.getTime() + 50 * 60_000), now)).toBeNull();
  });
});

describe("cancel, move and complete (O5)", () => {
  it("only the organization cancels, with a reason and a full refund", async () => {
    const { owner } = await liveOrg(1);
    const c = await createClient();
    const b = await bookAndPay(c.auth, "10:00");
    await request().post(`/org/bookings/${b.id}/confirm`).set("Authorization", owner.auth).expect(200);
    const [m] = await db.select({ pid: bookings.professionalId }).from(bookings).where(eq(bookings.id, b.id));
    const pro = await createProfessionalAuthFor(m!.pid);
    const refused = await request()
      .post(`/pro/bookings/${b.id}/cancel`)
      .set("Authorization", pro)
      .send({})
      .expect(403);
    expect(refused.body.error.code).toBe("ORG_BOOKING");
    await request()
      .post(`/pro/bookings/${b.id}/reschedule`)
      .set("Authorization", pro)
      .send({ startsAt: at("12:00") })
      .expect(403);

    await request()
      .post(`/org/bookings/${b.id}/cancel`)
      .set("Authorization", owner.auth)
      .send({})
      .expect(400);
    const done = await request()
      .post(`/org/bookings/${b.id}/cancel`)
      .set("Authorization", owner.auth)
      .send({ reason: "Member is unwell" })
      .expect(200);
    expect(done.body.status).toBe("REFUNDED");
    const pays = await db.select().from(paymentTransactions).where(eq(paymentTransactions.bookingId, b.id));
    expect(pays.some((p) => p.status === "REFUNDED")).toBe(true);
    expect(await db.select().from(timeSlots).where(eq(timeSlots.bookingId, b.id))).toEqual([]);
  });

  it("the client moves it: a new time and a new provisional assignment", async () => {
    const { owner } = await liveOrg(1);
    const c = await createClient();
    const b = await bookAndPay(c.auth, "10:00");
    await request().post(`/org/bookings/${b.id}/confirm`).set("Authorization", owner.auth).expect(200);
    const moved = await request()
      .post(`/bookings/${b.id}/reschedule`)
      .set("Authorization", c.auth)
      .send({ startsAt: at("11:00", addisDate(4)) })
      .expect(200);
    expect(moved.body).toMatchObject({ startsAt: at("11:00", addisDate(4)), assignment: "PROVISIONAL" });
    expect(moved.body.professional.fullName).toBe("Tena Group");
    const [slot] = await db.select().from(timeSlots).where(eq(timeSlots.bookingId, b.id));
    expect(slot!.startsAt.toISOString()).toBe(at("11:00", addisDate(4)));
    // Off the calendar is refused
    await request()
      .post(`/bookings/${b.id}/reschedule`)
      .set("Authorization", c.auth)
      .send({ startsAt: at("16:00", addisDate(4)) })
      .expect(409);
  });

  it("a completed organization session credits the organization, not the member", async () => {
    const { owner, org } = await liveOrg(1);
    const c = await createClient();
    const b = await bookAndPay(c.auth, "10:00");
    await request().post(`/org/bookings/${b.id}/confirm`).set("Authorization", owner.auth).expect(200);
    expect(await completeBooking(b.id, { endedEarly: true })).toBe(true);
    const rows = await db
      .select()
      .from(earningEntries)
      .where(and(eq(earningEntries.bookingId, b.id)));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ organizationId: org.id, professionalId: null, type: "SESSION_EARNING" });
    const past = await request().get("/org/bookings?scope=past").set("Authorization", owner.auth).expect(200);
    expect(past.body.map((x: { status: string }) => x.status)).toEqual(["COMPLETED"]);
  });
});

/** A login for an existing professional (the member chosen by the organization). */
async function createProfessionalAuthFor(professionalId: string) {
  const { signAccessToken } = await import("../src/lib/jwt");
  const { professionals } = await import("../src/db/schema");
  const [p] = await db.select().from(professionals).where(eq(professionals.id, professionalId));
  return `Bearer ${signAccessToken({ sub: p!.userId, role: "PROFESSIONAL", pid: p!.id })}`;
}
