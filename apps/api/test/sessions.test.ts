// Prompt 9: session access, LiveKit token scope, chat over Socket.IO (encrypted at rest), notes privacy.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import jwt from "jsonwebtoken";
import { io as ioClient, type Socket } from "socket.io-client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { bookings, sessionMessages, sessionNotes, sessions } from "../src/db/schema";
import { attachRealtime } from "../src/realtime";
import { app, createClient, createProfessional, request, resetDb } from "./helpers";

let server: http.Server;
let url: string;
beforeAll(async () => {
  server = http.createServer(app);
  attachRealtime(server);
  await new Promise<void>((r) => server.listen(0, r));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));
beforeEach(resetDb);

/** A confirmed booking that starts in `minutesFromNow`. */
async function setup(minutesFromNow = 5, sessionType: "VIDEO" | "CHAT" | "IN_PERSON" | "VOICE" = "VIDEO") {
  const client = await createClient({ fullName: "Real Person" });
  const pro = await createProfessional();
  const startsAt = new Date(Date.now() + minutesFromNow * 60_000);
  const [b] = await db
    .insert(bookings)
    .values({
      clientId: client.client.id,
      professionalId: pro.pro.id,
      sessionType,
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

function connect(token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = ioClient(url, { auth: { token }, transports: ["websocket"], forceNew: true });
    s.on("connect", () => resolve(s));
    s.on("connect_error", reject);
  });
}

describe("joining sessions (FR-14)", () => {
  it("gives a LiveKit token scoped to this room and identity, valid until the end window, without recording", async () => {
    const { client, booking, session } = await setup(5);
    const res = await request()
      .get(`/sessions/by-booking/${booking.id}/join`)
      .set("Authorization", client.auth)
      .expect(200);
    expect(res.body.role).toBe("client");
    const claims = jwt.decode(res.body.token) as {
      video: Record<string, unknown>;
      sub: string;
      exp: number;
      nbf?: number;
    };
    expect(claims.video.room).toBe(session.roomName);
    expect(claims.video.roomJoin).toBe(true);
    expect(claims.video.roomRecord).toBe(false);
    expect(claims.video.roomAdmin).toBe(false);
    expect(claims.sub).toBe(`client:${client.client.id}`);
    // Expires at end + 15 min grace, not later
    const maxExp = (booking.endsAt.getTime() + 15 * 60_000) / 1000;
    expect(claims.exp).toBeLessThanOrEqual(Math.ceil(maxExp) + 2);
    // The professional sees the nickname (real name not shared)
    const proRes = await request()
      .get(`/sessions/by-booking/${booking.id}/join`)
      .set("Authorization", (await proAuth(booking.professionalId)) ?? "")
      .expect(200);
    expect(proRes.body.otherName).toMatch(/^Nick/);
  });

  it("voice sessions only allow the microphone", async () => {
    const { client, booking } = await setup(5, "VOICE");
    const res = await request()
      .get(`/sessions/by-booking/${booking.id}/join`)
      .set("Authorization", client.auth)
      .expect(200);
    const claims = jwt.decode(res.body.token) as { video: { canPublishSources: string[] } };
    expect(claims.video.canPublishSources.map((s) => s.toLowerCase())).toEqual(["microphone"]);
  });

  it("refuses to join too early, after the end, for in-person, or for unconfirmed bookings", async () => {
    const early = await setup(60);
    expect(
      (
        await request()
          .get(`/sessions/by-booking/${early.booking.id}/join`)
          .set("Authorization", early.client.auth)
      ).body.error.code,
    ).toBe("TOO_EARLY");
    const late = await setup(-120);
    expect(
      (
        await request()
          .get(`/sessions/by-booking/${late.booking.id}/join`)
          .set("Authorization", late.client.auth)
      ).body.error.code,
    ).toBe("SESSION_OVER");
    const inPerson = await setup(5, "IN_PERSON");
    expect(
      (
        await request()
          .get(`/sessions/by-booking/${inPerson.booking.id}/join`)
          .set("Authorization", inPerson.client.auth)
      ).body.error.code,
    ).toBe("NOT_ONLINE");
    const pending = await setup(5);
    await db.update(bookings).set({ status: "PENDING_ACCEPT" }).where(eq(bookings.id, pending.booking.id));
    expect(
      (
        await request()
          .get(`/sessions/by-booking/${pending.booking.id}/join`)
          .set("Authorization", pending.client.auth)
      ).body.error.code,
    ).toBe("NOT_CONFIRMED");
  });

  it("other clients and professionals cannot open the session (404, no leak)", async () => {
    const { booking, session } = await setup(5);
    const stranger = await createClient();
    const otherPro = await createProfessional();
    await request()
      .get(`/sessions/by-booking/${booking.id}/join`)
      .set("Authorization", stranger.auth)
      .expect(404);
    await request().get(`/sessions/${session.id}/messages`).set("Authorization", otherPro.auth).expect(404);
  });
});

async function proAuth(professionalId: string) {
  const { signAccessToken } = await import("../src/lib/jwt");
  const { professionals } = await import("../src/db/schema");
  const [p] = await db.select().from(professionals).where(eq(professionals.id, professionalId));
  return `Bearer ${signAccessToken({ sub: p!.userId, role: "PROFESSIONAL", pid: p!.id })}`;
}

describe("chat over Socket.IO", () => {
  it("delivers messages with typing and read status, and stores them encrypted", async () => {
    const { client, pro, session } = await setup(5, "CHAT");
    const a = await connect(client.token);
    const b = await connect(pro.token);
    const joinA = await a.emitWithAck("session:join", { sessionId: session.id });
    const joinB = await b.emitWithAck("session:join", { sessionId: session.id });
    expect(joinA.ok && joinB.ok).toBe(true);

    const typing = new Promise((r) => b.once("session:typing", r));
    a.emit("session:typing", { sessionId: session.id, typing: true });
    expect(await typing).toEqual({ typing: true });

    const received = new Promise<{ body: string; mine: boolean }>((r) => b.once("session:message", r));
    const ack = await a.emitWithAck("session:message", {
      sessionId: session.id,
      body: "Selam, I feel nervous today",
    });
    expect(ack.ok).toBe(true);
    const msg = await received;
    expect(msg.body).toBe("Selam, I feel nervous today");
    expect(msg.mine).toBe(false);

    const [row] = await db.select().from(sessionMessages).where(eq(sessionMessages.sessionId, session.id));
    expect(row!.bodyEncrypted).toMatch(/^v1:/);
    expect(row!.bodyEncrypted).not.toContain("nervous");

    const read = new Promise<{ ids: string[] }>((r) => a.once("session:read", r));
    b.emit("session:read", { sessionId: session.id });
    expect((await read).ids).toEqual([row!.id]);

    const history = await request()
      .get(`/sessions/${session.id}/messages`)
      .set("Authorization", client.auth)
      .expect(200);
    expect(history.body[0]).toMatchObject({ body: "Selam, I feel nervous today", mine: true });
    a.disconnect();
    b.disconnect();
  });

  it("rejects sockets without a token and outsiders joining a room", async () => {
    await expect(connect("bad-token")).rejects.toThrow();
    const { session } = await setup(5, "CHAT");
    const stranger = await createClient();
    const s = await connect(stranger.token);
    expect((await s.emitWithAck("session:join", { sessionId: session.id })).ok).toBe(false);
    expect((await s.emitWithAck("session:message", { sessionId: session.id, body: "hi" })).ok).toBe(false);
    s.disconnect();
  });
});

describe("private notes and start/end", () => {
  it("notes are encrypted and only the professional can read them", async () => {
    const { client, pro, session } = await setup(5);
    await request()
      .put(`/sessions/${session.id}/notes`)
      .set("Authorization", pro.auth)
      .send({ body: "Client reports better sleep." })
      .expect(200);
    const [n] = await db.select().from(sessionNotes).where(eq(sessionNotes.sessionId, session.id));
    expect(n!.bodyEncrypted).not.toContain("sleep");
    expect(
      (await request().get(`/sessions/${session.id}/notes`).set("Authorization", pro.auth)).body.body,
    ).toBe("Client reports better sleep.");
    await request().get(`/sessions/${session.id}/notes`).set("Authorization", client.auth).expect(404);
    await request()
      .put(`/sessions/${session.id}/notes`)
      .set("Authorization", client.auth)
      .send({ body: "x" })
      .expect(404);
  });

  it("only the professional can start; recording consent defaults to off", async () => {
    const { client, pro, session } = await setup(5);
    await request().post(`/sessions/${session.id}/start`).set("Authorization", client.auth).expect(404);
    await request().post(`/sessions/${session.id}/start`).set("Authorization", pro.auth).expect(200);
    const [s] = await db.select().from(sessions).where(eq(sessions.id, session.id));
    expect(s!.status).toBe("LIVE");
    expect(s!.recordingConsentClient || s!.recordingConsentProfessional).toBe(false);
  });

  it("the professional ending an attended session early completes it, so the client can rate it at once", async () => {
    const { client, pro, booking, session } = await setup(-5);
    await request()
      .get(`/sessions/by-booking/${booking.id}/join`)
      .set("Authorization", client.auth)
      .expect(200);
    await request().post(`/sessions/${session.id}/start`).set("Authorization", pro.auth).expect(200);
    // The client leaving does not end anything
    await request().post(`/sessions/${session.id}/end`).set("Authorization", client.auth).expect(200);
    expect((await db.select().from(bookings).where(eq(bookings.id, booking.id)))[0]!.status).toBe(
      "CONFIRMED",
    );

    await request().post(`/sessions/${session.id}/end`).set("Authorization", pro.auth).expect(200);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, booking.id));
    expect(b!.status).toBe("COMPLETED");
    await request()
      .post("/reviews")
      .set("Authorization", client.auth)
      .send({ sessionId: session.id, rating: 5, tags: [], isAnonymous: false })
      .expect(201);
  });

  it("ending a session the client never joined does not complete it", async () => {
    const { pro, booking, session } = await setup(-5);
    await request().post(`/sessions/${session.id}/start`).set("Authorization", pro.auth).expect(200);
    await request().post(`/sessions/${session.id}/end`).set("Authorization", pro.auth).expect(200);
    const [b] = await db.select().from(bookings).where(eq(bookings.id, booking.id));
    expect(b!.status).toBe("CONFIRMED");
  });
});

describe("voice notes", () => {
  it("plays back the recorded bytes, serves byte ranges, and says clearly when the file is gone", async () => {
    const { client, pro, session } = await setup(5);
    // A WebM file starts with the EBML magic bytes; the rest stands in for the audio
    const audio = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2000, 7)]);
    const sent = await request()
      .post(`/sessions/${session.id}/voice`)
      .set("Authorization", client.auth)
      .field("seconds", "3")
      .attach("file", audio, { filename: "voice.webm", contentType: "audio/webm" })
      .expect(201);

    const link = await request()
      .get(`/sessions/${session.id}/voice/${sent.body.id}`)
      .set("Authorization", pro.auth)
      .expect(200);
    const path = new URL(link.body.url).pathname;
    const full = await request()
      .get(path)
      .buffer(true)
      .parse((res, cb) => {
        const parts: Buffer[] = [];
        res.on("data", (c: Buffer) => parts.push(c));
        res.on("end", () => cb(null, Buffer.concat(parts)));
      });
    expect(full.status).toBe(200);
    expect(full.headers["content-type"]).toBe("audio/webm");
    expect(Buffer.compare(full.body as Buffer, audio)).toBe(0);

    const part = await request().get(path).set("Range", "bytes=0-3").expect(206);
    expect(part.headers["content-range"]).toBe(`bytes 0-3/${audio.length}`);
    await request()
      .get(path)
      .set("Range", `bytes=${audio.length + 10}-`)
      .expect(416);

    // The file disappears (e.g. a host without a persistent disk was redeployed)
    const { getStorage } = await import("../src/providers/storage");
    const [m] = await db.select().from(sessionMessages).where(eq(sessionMessages.id, sent.body.id));
    await getStorage().delete(m!.voiceKey!.split("|")[0]!);
    const gone = await request()
      .get(`/sessions/${session.id}/voice/${sent.body.id}`)
      .set("Authorization", pro.auth)
      .expect(404);
    expect(gone.body.error.code).toBe("VOICE_GONE");
    expect((await request().get(path).expect(404)).body.error.code).toBe("FILE_GONE");
  });
});
