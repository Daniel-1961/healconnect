// Prompt 14: call center console and masked phone sessions (FR-18).
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { auditLogs, bookings, callLogs, clients, sessions, users } from "../src/db/schema";
import { autoBridge, MAX_CALLS_PER_SESSION, releasePhone } from "../src/features/calls/phone.service";
import { mockSms } from "../src/providers/sms";
import { mockVoice, signVoiceWebhook } from "../src/providers/voice";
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

async function phoneSession(minutesFromNow = 5) {
  const client = await createClient();
  const pro = await createProfessional();
  const startsAt = new Date(Date.now() + minutesFromNow * 60_000);
  const [b] = await db
    .insert(bookings)
    .values({
      clientId: client.client.id,
      professionalId: pro.pro.id,
      sessionType: "PHONE",
      durationMinutes: 50,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 50 * 60_000),
      status: "CONFIRMED",
      price: 1000,
    })
    .returning();
  const [s] = await db
    .insert(sessions)
    .values({ bookingId: b!.id, roomName: `hc-${b!.id}` })
    .returning();
  return { client, pro, booking: b!, session: s! };
}

describe("call center console (FR-18)", () => {
  it("finds a caller by phone, shows only the last 4 digits, and audits the lookup", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    const c = await createClient();
    const res = await request()
      .get("/agent/callers")
      .query({ phone: c.user.phone })
      .set("Authorization", agent.auth)
      .expect(200);
    expect(res.body.client.id).toBe(c.client.id);
    expect(res.body.client.phoneMasked).toBe(`•••• ${c.user.phone!.slice(-4)}`);
    expect(JSON.stringify(res.body)).not.toContain(c.user.phone);
    expect(JSON.stringify(res.body)).not.toContain(c.client.fullName!);
    const none = await request()
      .get("/agent/callers")
      .query({ phone: "+251911000999" })
      .set("Authorization", agent.auth)
      .expect(200);
    expect(none.body.client).toBeNull();
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "caller.lookup"));
    expect(logs).toHaveLength(2);
  });

  it("clients and professionals cannot use the console", async () => {
    const c = await createClient();
    const p = await createProfessional();
    await request()
      .get("/agent/callers")
      .query({ phone: c.user.phone })
      .set("Authorization", c.auth)
      .expect(403);
    await request().get("/agent/call-logs").set("Authorization", p.auth).expect(403);
  });

  it("creates an anonymous client only with consent, and refuses a phone that already exists", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    await request()
      .post("/agent/clients")
      .set("Authorization", agent.auth)
      .send({ phone: "+251911223344" })
      .expect(400);
    const res = await request()
      .post("/agent/clients")
      .set("Authorization", agent.auth)
      .send({ phone: "+251911223344", consent: true })
      .expect(201);
    expect(res.body.client.nickname).toBe("Caller 3344");
    expect(res.body.client.isAnonymous).toBe(true);
    const [c] = await db.select().from(clients).where(eq(clients.id, res.body.client.id));
    expect(c!.createdByAgentId).toBe(agent.agentId);
    expect(c!.consentAt).not.toBeNull();
    const [u] = await db.select().from(users).where(eq(users.id, c!.userId));
    expect(u!.passwordHash).toBeNull();
    await request()
      .post("/agent/clients")
      .set("Authorization", agent.auth)
      .send({ phone: "+251911223344", consent: true })
      .expect(409);
  });

  it("books a slot for the caller, sends a discreet payment link by SMS, and shows live status", async () => {
    const agent = await createStaff("SUPPORT_AGENT");
    const pro = await createProfessional({ instantBooking: false });
    const created = await request()
      .post("/agent/clients")
      .set("Authorization", agent.auth)
      .send({ phone: "+251911556677", consent: true })
      .expect(201);
    const clientId = created.body.client.id as string;
    const before = mockSms.sent.length;
    const res = await request()
      .post("/agent/bookings")
      .set("Authorization", agent.auth)
      .send({
        clientId,
        professionalId: pro.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: addisInstant(addisDate(2), "10:00"),
        currency: "ETB",
      })
      .expect(201);
    expect(res.body.booking.status).toBe("HELD");
    expect(res.body.linkSent).toBe(true);
    const sms = mockSms.sent.slice(before).find((m) => m.to === "+251911556677");
    expect(sms?.text).toMatch(/Pay here: http/);
    expect(sms?.text.toLowerCase()).not.toMatch(/mental|therap|psych|counsel/);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, res.body.booking.id));
    expect(b!.createdByAgentId).toBe(agent.agentId);

    // Pay through the mock provider, then the agent sees CONFIRMED (agent bookings skip manual accept)
    const pay = await request().get(`/agent/bookings/${b!.id}`).set("Authorization", agent.auth).expect(200);
    expect(pay.body.paymentStatus).toBe("PENDING");
    const { onPaymentSuccessful } = await import("../src/features/booking/booking.service");
    await onPaymentSuccessful(b!.id);
    const after = await request()
      .get(`/agent/bookings/${b!.id}`)
      .set("Authorization", agent.auth)
      .expect(200);
    expect(after.body.status).toBe("CONFIRMED");
  });

  it("assigns tickets to another agent and escalates", async () => {
    const a1 = await createStaff("SUPPORT_AGENT");
    const a2 = await createStaff("SUPPORT_AGENT");
    const t = await request()
      .post("/agent/tickets")
      .set("Authorization", a1.auth)
      .send({ subject: "Caller asks about refund" })
      .expect(201);
    await request()
      .patch(`/agent/tickets/${t.body.id}`)
      .set("Authorization", a1.auth)
      .send({ assignTo: a2.agentId, status: "ESCALATED" })
      .expect(200);
    const list = await request().get("/agent/tickets").set("Authorization", a2.auth).expect(200);
    const row = list.body.find((x: { id: string }) => x.id === t.body.id);
    expect(row.status).toBe("ESCALATED");
    expect(row.agent).toMatch(/^Agent /);
    const agents = await request().get("/agent/agents").set("Authorization", a1.auth).expect(200);
    expect(agents.body).toHaveLength(2);
  });
});

describe("masked phone sessions (FR-18)", () => {
  it("bridges both real numbers through the provider without ever returning them", async () => {
    const { client, pro, booking } = await phoneSession(5);
    const res = await request()
      .post(`/sessions/by-booking/${booking.id}/phone/call`)
      .set("Authorization", client.auth)
      .expect(200);
    expect(res.body.lastCall.status).toBe("ringing");
    expect(res.body.callsLeft).toBe(MAX_CALLS_PER_SESSION - 1);
    const call = [...mockVoice.calls.values()].at(-1)!;
    expect([call.a, call.b].sort()).toEqual([client.user.phone, pro.user.phone].sort());
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(client.user.phone);
    expect(body).not.toContain(pro.user.phone);
    // Pressing again while ringing does not start a second call
    const again = await request()
      .post(`/sessions/by-booking/${booking.id}/phone/call`)
      .set("Authorization", pro.auth)
      .expect(200);
    expect(again.body.callsLeft).toBe(MAX_CALLS_PER_SESSION - 1);
  });

  it("gives both sides the same temporary proxy number, released after the session", async () => {
    const { client, pro, booking } = await phoneSession(5);
    const a = await request()
      .post(`/sessions/by-booking/${booking.id}/phone/proxy`)
      .set("Authorization", client.auth)
      .expect(200);
    const b = await request()
      .post(`/sessions/by-booking/${booking.id}/phone/proxy`)
      .set("Authorization", pro.auth)
      .expect(200);
    expect(a.body.proxyNumber).toMatch(/^\+251/);
    expect(b.body.proxyNumber).toBe(a.body.proxyNumber);
    expect(a.body.proxyNumber).not.toBe(client.user.phone);
    await releasePhone(booking.id);
    const after = await request()
      .get(`/sessions/by-booking/${booking.id}/phone`)
      .set("Authorization", client.auth)
      .expect(200);
    expect(after.body.proxyNumber).toBeNull();
  });

  it("refuses outsiders, too early, and non-phone sessions", async () => {
    const { booking } = await phoneSession(5);
    const other = await createClient();
    await request()
      .post(`/sessions/by-booking/${booking.id}/phone/call`)
      .set("Authorization", other.auth)
      .expect(404);
    const early = await phoneSession(120);
    const r = await request()
      .post(`/sessions/by-booking/${early.booking.id}/phone/call`)
      .set("Authorization", early.client.auth)
      .expect(403);
    expect(r.body.error.code).toBe("TOO_EARLY");
    const video = await phoneSession(5);
    await db.update(bookings).set({ sessionType: "VIDEO" }).where(eq(bookings.id, video.booking.id));
    const v = await request()
      .post(`/sessions/by-booking/${video.booking.id}/phone/call`)
      .set("Authorization", video.client.auth)
      .expect(400);
    expect(v.body.error.code).toBe("NOT_PHONE");
  });

  it("webhook needs a valid signature and stores only status and length", async () => {
    const { client, booking, session } = await phoneSession(5);
    await request()
      .post(`/sessions/by-booking/${booking.id}/phone/call`)
      .set("Authorization", client.auth)
      .expect(200);
    const [log] = await db.select().from(callLogs).where(eq(callLogs.sessionId, session.id));
    const payload = JSON.stringify({
      providerRef: log!.providerRef,
      status: "in_progress",
      durationSec: 0,
      transcript: "should never be stored",
    });
    await request()
      .post("/voice/webhook")
      .set("Content-Type", "application/json")
      .set("x-voice-signature", "bad")
      .send(payload)
      .expect(401);
    await request()
      .post("/voice/webhook")
      .set("Content-Type", "application/json")
      .set("x-voice-signature", signVoiceWebhook(payload))
      .send(payload)
      .expect(200);
    const [s] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(s!.status).toBe("LIVE");
    const done = JSON.stringify({ providerRef: log!.providerRef, status: "completed", durationSec: 2950 });
    await request()
      .post("/voice/webhook")
      .set("Content-Type", "application/json")
      .set("x-voice-signature", signVoiceWebhook(done))
      .send(done)
      .expect(200);
    // A late "ringing" event does not undo the final state
    const late = JSON.stringify({ providerRef: log!.providerRef, status: "ringing", durationSec: 0 });
    await request()
      .post("/voice/webhook")
      .set("Content-Type", "application/json")
      .set("x-voice-signature", signVoiceWebhook(late))
      .send(late)
      .expect(200);
    const [after] = await db.select().from(callLogs).where(eq(callLogs.id, log!.id));
    expect(after!.status).toBe("completed");
    expect(after!.durationSec).toBe(2950);
    expect(JSON.stringify(after)).not.toContain("transcript");
    const agent = await createStaff("SUPPORT_AGENT");
    const list = await request().get("/agent/call-logs").set("Authorization", agent.auth).expect(200);
    expect(list.body[0].durationSec).toBe(2950);
    expect(JSON.stringify(list.body)).not.toMatch(/\+251/);
  });

  it("the start-time job calls both sides, but skips moved or cancelled bookings", async () => {
    const { booking, session } = await phoneSession(2);
    await autoBridge(booking.id, new Date(0).toISOString()); // stale job: time changed
    expect(await db.select().from(callLogs).where(eq(callLogs.sessionId, session.id))).toHaveLength(0);
    await autoBridge(booking.id, booking.startsAt.toISOString());
    expect(await db.select().from(callLogs).where(eq(callLogs.sessionId, session.id))).toHaveLength(1);
  });
});
