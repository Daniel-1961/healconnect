// Prompt 24: security and privacy audit regressions.
// Encryption at rest for free text, cross-account access (IDOR), OTP abuse limits, data export completeness.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import {
  bookings,
  documents,
  familyMembers,
  sessions,
  sponsorshipApplications,
  supportMessages,
} from "../src/db/schema";
import { OTP_MAX_PER_HOUR } from "../src/features/auth/auth.service";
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

const isCipher = (v: string | null | undefined) => typeof v === "string" && v.startsWith("v1:");

describe("free text with possible health details is encrypted at rest", () => {
  it("booking note: ciphertext in the database, readable by the client and the professional only", async () => {
    const c = await createClient();
    const p = await createProfessional();
    const otherPro = await createProfessional();
    const admin = await createStaff("ADMIN");
    const note = "I have had panic attacks since my father died.";
    const res = await request()
      .post("/bookings")
      .set("Authorization", c.auth)
      .send({
        professionalId: p.pro.id,
        sessionType: "VIDEO",
        durationMinutes: 50,
        startsAt: addisInstant(addisDate(3), "10:00"),
        currency: "ETB",
        clientNote: note,
      })
      .expect(201);
    const [row] = await db.select().from(bookings).where(eq(bookings.id, res.body.id));
    expect(isCipher(row!.clientNote)).toBe(true);
    expect(row!.clientNote).not.toContain("panic");
    expect(res.body.clientNote).toBe(note);
    await db.update(bookings).set({ status: "CONFIRMED" }).where(eq(bookings.id, row!.id));
    const proList = await request()
      .get("/pro/bookings")
      .query({ scope: "upcoming" })
      .set("Authorization", p.auth)
      .expect(200);
    expect(proList.body.find((b: { id: string }) => b.id === row!.id).clientNote).toBe(note);
    const otherList = await request()
      .get("/pro/bookings")
      .query({ scope: "upcoming" })
      .set("Authorization", otherPro.auth)
      .expect(200);
    expect(JSON.stringify(otherList.body)).not.toContain("panic");
    const adminView = await request().get("/admin/bookings").set("Authorization", admin.auth).expect(200);
    expect(JSON.stringify(adminView.body)).not.toContain("panic");
  });

  it("support messages, family notes and sponsorship reasons are ciphertext in the database", async () => {
    const c = await createClient();
    const agent = await createStaff("SUPPORT_AGENT");
    const t = await request()
      .post("/support/tickets")
      .set("Authorization", c.auth)
      .send({ subject: "Need help", body: "I stopped my medication last week." })
      .expect(201);
    const [m] = await db.select().from(supportMessages).where(eq(supportMessages.ticketId, t.body.id));
    expect(isCipher(m!.body)).toBe(true);
    const agentView = await request()
      .get(`/support/tickets/${t.body.id}/messages`)
      .set("Authorization", agent.auth)
      .expect(200);
    expect(agentView.body.messages[0].body).toBe("I stopped my medication last week.");

    await request()
      .post("/me/family")
      .set("Authorization", c.auth)
      .send({ name: "Mom", relationship: "PARENT", notes: "Has diabetes" })
      .expect(201);
    const [f] = await db.select().from(familyMembers).where(eq(familyMembers.clientId, c.client.id));
    expect(isCipher(f!.notes)).toBe(true);
    expect((await request().get("/me/family").set("Authorization", c.auth).expect(200)).body[0].notes).toBe(
      "Has diabetes",
    );

    const admin = await createStaff("ADMIN");
    const s = await request()
      .post("/admin/sponsors")
      .set("Authorization", admin.auth)
      .send({ name: "NGO", kind: "NGO", contactEmail: "a@ngo.org" })
      .expect(201);
    const prog = await request()
      .post(`/admin/sponsors/${s.body.id}/programs`)
      .set("Authorization", admin.auth)
      .send({ name: "Program", maxSessionsPerClient: 2, subsidyPercent: 100 })
      .expect(201);
    await request()
      .post(`/sponsored-programs/${prog.body.id}/apply`)
      .set("Authorization", c.auth)
      .send({ reason: "I lost my job and feel very low." })
      .expect(201);
    const [a] = await db
      .select()
      .from(sponsorshipApplications)
      .where(eq(sponsorshipApplications.clientId, c.client.id));
    expect(isCipher(a!.reason)).toBe(true);
    const queue = await request()
      .get("/sponsorship-applications")
      .set("Authorization", admin.auth)
      .expect(200);
    expect(queue.body[0].reason).toBe("I lost my job and feel very low.");
  });

  it("rows written before encryption still read correctly", async () => {
    const c = await createClient();
    await db
      .insert(familyMembers)
      .values({ clientId: c.client.id, name: "Old", relationship: "CHILD", notes: "plain legacy note" });
    expect((await request().get("/me/family").set("Authorization", c.auth).expect(200)).body[0].notes).toBe(
      "plain legacy note",
    );
  });
});

describe("no cross-account access (IDOR)", () => {
  it("another client gets 404 on every personal resource", async () => {
    const owner = await createClient();
    const other = await createClient();
    const p = await createProfessional();
    const startsAt = new Date(Date.now() - 3_600_000);
    const [b] = await db
      .insert(bookings)
      .values({
        clientId: owner.client.id,
        professionalId: p.pro.id,
        sessionType: "CHAT",
        durationMinutes: 50,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 50 * 60_000),
        status: "CONFIRMED",
        price: 500,
      })
      .returning();
    const [s] = await db
      .insert(sessions)
      .values({ bookingId: b!.id, roomName: `hc-${b!.id}` })
      .returning();
    const [d] = await db
      .insert(documents)
      .values({
        ownerClientId: owner.client.id,
        kind: "LAB_RESULT",
        fileName: "x.pdf",
        mimeType: "application/pdf",
        sizeBytes: 1,
        storageKey: `k-${Date.now()}`,
        scanStatus: "CLEAN",
      })
      .returning();
    const t = await request()
      .post("/support/tickets")
      .set("Authorization", owner.auth)
      .send({ subject: "Private", body: "Private message" })
      .expect(201);
    const [fm] = await db
      .insert(familyMembers)
      .values({ clientId: owner.client.id, name: "Kid", relationship: "CHILD" })
      .returning();

    const attempts: [string, () => Promise<{ status: number }>][] = [
      ["booking", () => request().get(`/bookings/${b!.id}`).set("Authorization", other.auth)],
      [
        "cancel booking",
        () => request().post(`/bookings/${b!.id}/cancel`).set("Authorization", other.auth).send({}),
      ],
      [
        "session join",
        () => request().get(`/sessions/by-booking/${b!.id}/join`).set("Authorization", other.auth),
      ],
      ["chat messages", () => request().get(`/sessions/${s!.id}/messages`).set("Authorization", other.auth)],
      [
        "send chat",
        () =>
          request().post(`/sessions/${s!.id}/messages`).set("Authorization", other.auth).send({ body: "hi" }),
      ],
      ["document url", () => request().get(`/documents/${d!.id}/url`).set("Authorization", other.auth)],
      ["delete document", () => request().delete(`/documents/${d!.id}`).set("Authorization", other.auth)],
      [
        "ticket messages",
        () => request().get(`/support/tickets/${t.body.id}/messages`).set("Authorization", other.auth),
      ],
      [
        "family member",
        () =>
          request()
            .put(`/me/family/${fm!.id}`)
            .set("Authorization", other.auth)
            .send({ name: "Hacked", relationship: "CHILD" }),
      ],
    ];
    const leaks: string[] = [];
    for (const [name, fn] of attempts) {
      const r = await fn();
      if (![403, 404].includes(r.status)) leaks.push(`${name} -> ${r.status}`);
    }
    expect(leaks).toEqual([]);
    // Nothing was changed
    const [after] = await db.select().from(bookings).where(eq(bookings.id, b!.id));
    expect(after!.status).toBe("CONFIRMED");
    const [fmAfter] = await db.select().from(familyMembers).where(eq(familyMembers.id, fm!.id));
    expect(fmAfter!.name).toBe("Kid");
  });
});

describe("OTP abuse limits", () => {
  it(`at most ${OTP_MAX_PER_HOUR} codes per phone per hour (SMS pumping)`, async () => {
    const phone = "+251911999111";
    const { otpCodes } = await import("../src/db/schema");
    // Earlier codes in the last hour (the resend wait is 1 minute, so insert them directly)
    for (let i = 0; i < OTP_MAX_PER_HOUR; i++)
      await db
        .insert(otpCodes)
        .values({
          phone,
          codeHash: "x",
          purpose: "LOGIN",
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(Date.now() - (i + 2) * 60_000),
        });
    const r = await request().post("/auth/otp/request").send({ phone }).expect(429);
    expect(r.body.error.code).toBe("OTP_TOO_MANY");
  });
});

describe("data protection (Ethiopia PDPP)", () => {
  it("the data export includes support messages and sponsorship requests, decrypted, without staff notes", async () => {
    const c = await createClient();
    const agent = await createStaff("SUPPORT_AGENT");
    const t = await request()
      .post("/support/tickets")
      .set("Authorization", c.auth)
      .send({ subject: "Question", body: "How do I pay?" })
      .expect(201);
    await request()
      .post(`/support/tickets/${t.body.id}/messages`)
      .set("Authorization", agent.auth)
      .send({ body: "Internal: check payment logs", isInternal: true })
      .expect(201);
    const ex = await request().get("/me/export").set("Authorization", c.auth).expect(200);
    const text = JSON.stringify(ex.body);
    expect(text).toContain("How do I pay?");
    expect(text).not.toContain("Internal: check payment logs");
    expect(text).not.toMatch(/"v1:/);
    expect(ex.body.sponsorshipRequests).toEqual([]);
  });
});
