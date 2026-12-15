// Care plans: follow-up after a session. Lifecycle, permissions, assessments, sweep timing, booking link.
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { bookings, carePlanItems, carePlans, notifications } from "../src/db/schema";
import { completeBooking } from "../src/features/booking/booking.service";
import { CARE_TIMING, sweepCarePlans } from "../src/features/careplans/careplans.service";
import { createClient, createProfessional, request, resetDb } from "./helpers";

beforeEach(resetDb);

const DAY = 86_400_000;
const inDays = (d: number, from = Date.now()) => new Date(from + d * DAY).toISOString();

/** A completed session between a new client and a new professional. */
async function completedSession() {
  const c = await createClient();
  const p = await createProfessional();
  const start = new Date(Date.now() - 3 * 3_600_000);
  const [b] = await db
    .insert(bookings)
    .values({
      clientId: c.client.id,
      professionalId: p.pro.id,
      sessionType: "VIDEO",
      durationMinutes: 50,
      startsAt: start,
      endsAt: new Date(start.getTime() + 50 * 60_000),
      status: "COMPLETED",
      completedAt: new Date(),
      price: 1000,
    })
    .returning();
  return { c, p, bookingId: b!.id };
}

const planBody = (bookingId: string, items?: unknown[]) => ({
  bookingId,
  message: "We worked on sleep. Next we practise breathing.",
  goals: ["Sleep 6 hours", "Fewer panic episodes"],
  items: items ?? [
    { type: "ASSESSMENT", dueAt: inDays(14), tool: "PHQ9" },
    { type: "ASSIGNMENT", dueAt: inDays(7), task: "Sleep diary every morning" },
    { type: "SESSION", dueAt: inDays(30), sessionType: "VIDEO" },
  ],
});

async function propose(auth: string, bookingId: string, items?: unknown[]) {
  return (
    await request()
      .post("/pro/care-plans")
      .set("Authorization", auth)
      .send(planBody(bookingId, items))
      .expect(201)
  ).body;
}

const eventsFor = async (userId: string) =>
  (
    await db
      .select({ event: notifications.event })
      .from(notifications)
      .where(eq(notifications.userId, userId))
  ).map((n) => n.event);

describe("care plans: proposal and answer", () => {
  it("professional proposes, client asks for changes, professional revises, client accepts", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId);
    expect(plan.status).toBe("PROPOSED");
    expect(plan.items.map((i: { type: string }) => i.type)).toEqual(["ASSIGNMENT", "ASSESSMENT", "SESSION"]); // by due date
    expect(plan.goals).toEqual(["Sleep 6 hours", "Fewer panic episodes"]);
    expect(await eventsFor(c.user.id)).toContain("care_plan_proposed");

    // Stored encrypted
    const [row] = await db.select().from(carePlans).where(eq(carePlans.id, plan.id));
    expect(row!.messageEncrypted).toMatch(/^v1:/);

    // Only one decision per session
    const dup = await request()
      .post("/pro/care-plans")
      .set("Authorization", p.auth)
      .send(planBody(bookingId))
      .expect(409);
    expect(dup.body.error.code).toBe("CARE_PLAN_EXISTS");

    const ch = await request()
      .post(`/care-plans/${plan.id}/request-changes`)
      .set("Authorization", c.auth)
      .send({ comment: "Chat instead of video please" })
      .expect(200);
    expect(ch.body.status).toBe("CHANGES_REQUESTED");
    expect(await eventsFor(p.user.id)).toContain("care_plan_changes_requested");
    const seen = await request().get(`/pro/care-plans/${plan.id}`).set("Authorization", p.auth).expect(200);
    expect(seen.body.clientComment).toBe("Chat instead of video please");

    const rev = await request()
      .put(`/pro/care-plans/${plan.id}`)
      .set("Authorization", p.auth)
      .send({ ...planBody(bookingId), items: [{ type: "SESSION", dueAt: inDays(30), sessionType: "CHAT" }] })
      .expect(200);
    expect(rev.body.status).toBe("PROPOSED");
    expect(rev.body.items).toHaveLength(1);
    expect(rev.body.clientComment).toBeNull();

    const acc = await request()
      .post(`/care-plans/${plan.id}/accept`)
      .set("Authorization", c.auth)
      .expect(200);
    expect(acc.body.status).toBe("ACTIVE");
    expect(await eventsFor(p.user.id)).toContain("care_plan_accepted");
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", c.auth).expect(409); // once
  });

  it("no follow-up needed is a decision, not a plan the client sees", async () => {
    const { c, p, bookingId } = await completedSession();
    const due = await request().get("/pro/care-plans/decisions-due").set("Authorization", p.auth).expect(200);
    expect(due.body.map((d: { bookingId: string }) => d.bookingId)).toEqual([bookingId]);

    const r = await request()
      .post("/pro/care-plans")
      .set("Authorization", p.auth)
      .send({ bookingId, noFollowUp: true, note: "Goals reached" })
      .expect(201);
    expect(r.body.status).toBe("NO_FOLLOW_UP");
    expect(
      (await request().get("/pro/care-plans/decisions-due").set("Authorization", p.auth)).body,
    ).toHaveLength(0);
    expect((await request().get("/care-plans").set("Authorization", c.auth)).body).toHaveLength(0);
    expect(await eventsFor(c.user.id)).not.toContain("care_plan_proposed");
  });

  it("decisions due: one row per client, for the latest session, and none while a plan is open", async () => {
    const { c, p, bookingId: older } = await completedSession();
    const start = new Date(Date.now() - 3_600_000 * 2);
    const [latest] = await db
      .insert(bookings)
      .values({
        clientId: c.client.id,
        professionalId: p.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: start,
        endsAt: new Date(start.getTime() + 50 * 60_000),
        status: "COMPLETED",
        completedAt: new Date(),
        price: 1000,
      })
      .returning();
    const due = async () =>
      (
        await request().get("/pro/care-plans/decisions-due").set("Authorization", p.auth).expect(200)
      ).body.map((d: { bookingId: string }) => d.bookingId);
    expect(await due()).toEqual([latest!.id]);

    // A plan from the older session is open: no decision is asked for the newer one
    await propose(p.auth, older);
    expect(await due()).toEqual([]);
  });

  it("decline cancels the steps and tells the professional", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId);
    const d = await request()
      .post(`/care-plans/${plan.id}/decline`)
      .set("Authorization", c.auth)
      .send({ reason: "Cost" })
      .expect(200);
    expect(d.body.status).toBe("DECLINED");
    expect(d.body.items.every((i: { status: string }) => i.status === "CANCELLED")).toBe(true);
    expect(await eventsFor(p.user.id)).toContain("care_plan_declined");
  });

  it("validates the plan: completed session, steps with what they need, due dates ahead", async () => {
    const { p, bookingId } = await completedSession();
    await db.update(bookings).set({ status: "CONFIRMED" }).where(eq(bookings.id, bookingId));
    const notDone = await request()
      .post("/pro/care-plans")
      .set("Authorization", p.auth)
      .send(planBody(bookingId))
      .expect(400);
    expect(notDone.body.error.code).toBe("SESSION_NOT_COMPLETED");
    await db.update(bookings).set({ status: "COMPLETED" }).where(eq(bookings.id, bookingId));

    const bad = async (items: unknown[], code: string) => {
      const r = await request()
        .post("/pro/care-plans")
        .set("Authorization", p.auth)
        .send(planBody(bookingId, items))
        .expect(400);
      expect(r.body.error.code).toBe(code);
    };
    await bad([{ type: "SESSION", dueAt: inDays(10) }], "SESSION_TYPE_REQUIRED");
    await bad([{ type: "ASSESSMENT", dueAt: inDays(10) }], "TOOL_REQUIRED");
    await bad([{ type: "ASSIGNMENT", dueAt: inDays(10) }], "ASSIGNMENT_REQUIRED");
    await bad([{ type: "ASSESSMENT", dueAt: inDays(-1), tool: "GAD7" }], "INVALID_DUE_DATE");
    await bad([], "VALIDATION_ERROR");
  });
});

describe("care plans: who can see and do what", () => {
  it("other clients and professionals get 404; clients do not see scores", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId);
    const other = await createClient();
    const otherPro = await createProfessional();
    await request().get(`/care-plans/${plan.id}`).set("Authorization", other.auth).expect(404);
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", other.auth).expect(404);
    await request().get(`/pro/care-plans/${plan.id}`).set("Authorization", otherPro.auth).expect(404);
    await request().post(`/pro/care-plans/${plan.id}/end`).set("Authorization", otherPro.auth).expect(404);
    // Another professional cannot plan for someone else's session
    await request()
      .post("/pro/care-plans")
      .set("Authorization", otherPro.auth)
      .send(planBody(bookingId))
      .expect(404);
    // Roles
    await request()
      .post("/pro/care-plans")
      .set("Authorization", c.auth)
      .send(planBody(bookingId))
      .expect(403);
    await request().get("/care-plans").set("Authorization", p.auth).expect(403);

    const mine = await request().get(`/care-plans/${plan.id}`).set("Authorization", c.auth).expect(200);
    expect(mine.body.items[0]).not.toHaveProperty("score");
    // The professional sees the nickname, not the real name (not shared on the booking)
    const seen = await request().get(`/pro/care-plans/${plan.id}`).set("Authorization", p.auth).expect(200);
    expect(seen.body.client.displayName).toBe(c.client.nickname);
  });
});

describe("care plans: following the plan", () => {
  it("assessment is scored on the server; a self-harm answer alerts the professional; plan completes", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId, [
      { type: "ASSESSMENT", dueAt: inDays(14), tool: "PHQ9" },
      { type: "ASSIGNMENT", dueAt: inDays(7), task: "Breathing twice a day" },
    ]);
    const [assignment, assessment] = plan.items;
    // Not before accepting
    await request()
      .post(`/care-plans/${plan.id}/items/${assessment.id}/assessment`)
      .set("Authorization", c.auth)
      .send({ answers: [1, 1, 1, 1, 1, 1, 1, 1, 0] })
      .expect(409);
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", c.auth).expect(200);

    await request()
      .post(`/care-plans/${plan.id}/items/${assessment.id}/assessment`)
      .set("Authorization", c.auth)
      .send({ answers: [1, 1] })
      .expect(400);
    const r = await request()
      .post(`/care-plans/${plan.id}/items/${assessment.id}/assessment`)
      .set("Authorization", c.auth)
      .send({ answers: [2, 2, 1, 1, 1, 1, 1, 0, 1] })
      .expect(201);
    expect(r.body).toEqual({ score: 10, band: "moderate", crisis: true });
    expect(await eventsFor(p.user.id)).toContain("care_assessment_alert");
    await request()
      .post(`/care-plans/${plan.id}/items/${assessment.id}/assessment`)
      .set("Authorization", c.auth)
      .send({ answers: [0, 0, 0, 0, 0, 0, 0, 0, 0] })
      .expect(409);

    const pro = await request().get(`/pro/care-plans/${plan.id}`).set("Authorization", p.auth).expect(200);
    const scored = pro.body.items.find((i: { id: string }) => i.id === assessment.id);
    expect(scored).toMatchObject({ status: "DONE", score: 10, band: "moderate", flagged: true });
    const att = await request()
      .get("/pro/care-plans?filter=attention")
      .set("Authorization", p.auth)
      .expect(200);
    expect(att.body.map((x: { id: string }) => x.id)).toEqual([plan.id]);

    await request()
      .post(`/care-plans/${plan.id}/items/${assignment.id}/done`)
      .set("Authorization", c.auth)
      .expect(204);
    const done = await request().get(`/care-plans/${plan.id}`).set("Authorization", c.auth).expect(200);
    expect(done.body.status).toBe("COMPLETED");
    expect(done.body.progress).toEqual({ done: 2, total: 2 });
  });

  it("a completed session with the same professional after accepting fills the session step", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId, [
      { type: "SESSION", dueAt: inDays(30), sessionType: "VIDEO" },
    ]);
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", c.auth).expect(200);

    const start = new Date(Date.now() - 2 * 3_600_000);
    const [b] = await db
      .insert(bookings)
      .values({
        clientId: c.client.id,
        professionalId: p.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: start,
        endsAt: new Date(start.getTime() + 50 * 60_000),
        status: "CONFIRMED",
        price: 1000,
      })
      .returning();
    expect(await completeBooking(b!.id)).toBe(true);
    const [it] = await db.select().from(carePlanItems).where(eq(carePlanItems.planId, plan.id));
    expect(it).toMatchObject({ status: "DONE", bookingId: b!.id });
    const [row] = await db.select().from(carePlans).where(eq(carePlans.id, plan.id));
    expect(row!.status).toBe("COMPLETED");
    // The old "free follow-up" message is no longer sent
    expect(await eventsFor(c.user.id)).not.toContain("follow_up_due");
  });

  it("the professional can end an active plan; the client is told", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId);
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", c.auth).expect(200);
    const e = await request().post(`/pro/care-plans/${plan.id}/end`).set("Authorization", p.auth).expect(200);
    expect(e.body.status).toBe("ENDED");
    expect(e.body.items.every((i: { status: string }) => i.status === "CANCELLED")).toBe(true);
    expect(await eventsFor(c.user.id)).toContain("care_plan_ended");
  });
});

describe("care plans: sweep timing", () => {
  it("reminds an unanswered proposal on day 2 and 5, then expires it on day 7, each once", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId);
    const t0 = Date.now();
    const count = async (uid: string, ev: string) => (await eventsFor(uid)).filter((e) => e === ev).length;

    await sweepCarePlans(new Date(t0 + 1 * DAY));
    expect(await count(c.user.id, "care_plan_reminder")).toBe(0);
    await sweepCarePlans(new Date(t0 + 2 * DAY + 1000));
    await sweepCarePlans(new Date(t0 + 2 * DAY + 2000));
    expect(await count(c.user.id, "care_plan_reminder")).toBe(1);
    await sweepCarePlans(new Date(t0 + 5 * DAY + 1000));
    expect(await count(c.user.id, "care_plan_reminder")).toBe(2);
    await sweepCarePlans(new Date(t0 + CARE_TIMING.answerDays * DAY + 1000));
    await sweepCarePlans(new Date(t0 + CARE_TIMING.answerDays * DAY + 2000));
    const [row] = await db.select().from(carePlans).where(eq(carePlans.id, plan.id));
    expect(row!.status).toBe("EXPIRED");
    expect(await count(p.user.id, "care_plan_expired")).toBe(1);
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", c.auth).expect(409);
  });

  it("steps: reminder the day before, one nudge after 3 days, missed after 7 (sessions 14)", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId, [
      { type: "ASSIGNMENT", dueAt: inDays(10), task: "Sleep diary" },
      { type: "SESSION", dueAt: inDays(10), sessionType: "VIDEO" },
    ]);
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", c.auth).expect(200);
    const due = Date.now() + 10 * DAY;
    const count = async (uid: string, ev: string) => (await eventsFor(uid)).filter((e) => e === ev).length;
    const status = async () =>
      (await db.select().from(carePlanItems).where(eq(carePlanItems.planId, plan.id)))
        .map((i) => `${i.type}:${i.status}`)
        .sort();

    await sweepCarePlans(new Date(due - 2 * DAY));
    expect(await count(c.user.id, "care_item_due")).toBe(0);
    await sweepCarePlans(new Date(due - DAY + 1000));
    await sweepCarePlans(new Date(due - DAY + 2000));
    expect(await count(c.user.id, "care_item_due")).toBe(2); // one per step, once each
    await sweepCarePlans(new Date(due + 3 * DAY + 1000));
    expect(await count(c.user.id, "care_item_overdue")).toBe(2);
    await sweepCarePlans(new Date(due + 7 * DAY + 1000));
    expect(await status()).toEqual(["ASSIGNMENT:MISSED", "SESSION:PENDING"]);
    expect(await count(p.user.id, "care_item_missed")).toBe(1);
    await sweepCarePlans(new Date(due + 14 * DAY + 1000));
    expect(await status()).toEqual(["ASSIGNMENT:MISSED", "SESSION:MISSED"]);
    const [row] = await db.select().from(carePlans).where(eq(carePlans.id, plan.id));
    expect(row!.status).toBe("COMPLETED"); // nothing left pending

    // A missed step can still be done late
    const a = plan.items.find((i: { type: string }) => i.type === "ASSIGNMENT");
    await db.update(carePlans).set({ status: "ACTIVE" }).where(eq(carePlans.id, plan.id));
    await request()
      .post(`/care-plans/${plan.id}/items/${a.id}/done`)
      .set("Authorization", c.auth)
      .expect(204);
  });

  it("does not chase a session step while the client has a session booked", async () => {
    const { c, p, bookingId } = await completedSession();
    const plan = await propose(p.auth, bookingId, [
      { type: "SESSION", dueAt: inDays(5), sessionType: "VIDEO" },
    ]);
    await request().post(`/care-plans/${plan.id}/accept`).set("Authorization", c.auth).expect(200);
    const start = new Date(Date.now() + 25 * DAY);
    await db.insert(bookings).values({
      clientId: c.client.id,
      professionalId: p.pro.id,
      sessionType: "VIDEO",
      durationMinutes: 50,
      startsAt: start,
      endsAt: new Date(start.getTime() + 50 * 60_000),
      status: "CONFIRMED",
      price: 1000,
    });
    await sweepCarePlans(new Date(Date.now() + 20 * DAY));
    const [it] = await db
      .select()
      .from(carePlanItems)
      .where(and(eq(carePlanItems.planId, plan.id), eq(carePlanItems.type, "SESSION")));
    expect(it!.status).toBe("PENDING");
    expect(await eventsFor(c.user.id)).not.toContain("care_item_overdue");
  });
});
