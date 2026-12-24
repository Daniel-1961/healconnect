// Prompt 15: documents (permissions, signed URLs, audit), second opinion, prescriptions (psychiatrists only,
// verified license, PDF, not editable, public verification, feature flag).
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { auditLogs, bookings, licenses, notifications, professionals, sessions } from "../src/db/schema";
import { addisDate, addisInstant, createClient, createProfessional, request, resetDb } from "./helpers";

beforeEach(resetDb);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

async function bookedPair(
  type: "PSYCHIATRIST" | "COUNSELOR" = "COUNSELOR",
  status: "CONFIRMED" | "COMPLETED" = "COMPLETED",
) {
  const c = await createClient({ fullName: "Abebech Tadesse" });
  const p = await createProfessional({ type });
  const startsAt = new Date(Date.now() - 3600_000);
  const [b] = await db
    .insert(bookings)
    .values({
      clientId: c.client.id,
      professionalId: p.pro.id,
      sessionType: "VIDEO",
      durationMinutes: 50,
      startsAt,
      endsAt: new Date(startsAt.getTime() + 50 * 60_000),
      status,
      price: 1000,
    })
    .returning();
  const [s] = await db
    .insert(sessions)
    .values({ bookingId: b!.id, roomName: `r-${b!.id}` })
    .returning();
  return { c, p, b: b!, s: s! };
}

describe("documents (FR-19)", () => {
  it("client uploads, shares with a booked professional, revokes; signed URL works; views are audited", async () => {
    const { c, p } = await bookedPair();
    const up = await request()
      .post("/documents")
      .set("Authorization", c.auth)
      .field("kind", "LAB_RESULT")
      .attach("file", PDF, "lab.pdf")
      .expect(201);
    const docId = up.body.id;
    // Not shared yet: professional cannot see it
    await request().get(`/documents/${docId}/url`).set("Authorization", p.auth).expect(404);
    await request().put(`/documents/${docId}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    const list = await request()
      .get(`/pro/clients/${c.client.id}/documents`)
      .set("Authorization", p.auth)
      .expect(200);
    expect(list.body).toHaveLength(1);
    const url = await request().get(`/documents/${docId}/url`).set("Authorization", p.auth).expect(200);
    expect(url.body.expiresInSeconds).toBe(300);
    const file = await request().get(new URL(url.body.url).pathname).expect(200);
    expect(file.headers["content-type"]).toBe("application/pdf");
    expect(Buffer.from(file.body).subarray(0, 5).toString()).toBe("%PDF-");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, docId));
    expect(logs.map((l) => l.action)).toContain("client_file.view");
    // Revoke
    await request().delete(`/documents/${docId}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    await request().get(`/documents/${docId}/url`).set("Authorization", p.auth).expect(404);
  });

  it("sharing tells the professional; asking for an opinion is flagged and told once; unsharing clears it", async () => {
    const { c, p, b } = await bookedPair();
    const up = await request()
      .post("/documents")
      .set("Authorization", c.auth)
      .field("kind", "LAB_RESULT")
      .attach("file", PDF, "lab.pdf")
      .expect(201);
    const docId = up.body.id;
    const proNotes = () => db.select().from(notifications).where(eq(notifications.userId, p.user.id));

    await request().put(`/documents/${docId}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    let notes = await proNotes();
    expect(notes.map((n) => n.event)).toEqual(["document_shared"]);
    expect(notes[0]!.link).toBe(`/pro/bookings/${b.id}`);
    // Sharing again changes nothing and tells nobody
    await request().put(`/documents/${docId}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    expect(await proNotes()).toHaveLength(1);

    // Asking for an opinion on a file already shared
    await request()
      .put(`/documents/${docId}/share/${p.pro.id}`)
      .set("Authorization", c.auth)
      .send({ opinion: true })
      .expect(204);
    notes = await proNotes();
    expect(notes.map((n) => n.event).sort()).toEqual(["document_shared", "opinion_requested"]);
    const proList = await request()
      .get(`/pro/clients/${c.client.id}/documents`)
      .set("Authorization", p.auth)
      .expect(200);
    expect(proList.body[0].opinionRequested).toBe(true);
    // Sharing again without asking keeps the request
    await request().put(`/documents/${docId}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    const mine = await request().get("/documents").set("Authorization", c.auth).expect(200);
    expect(mine.body.documents[0].sharedWith[0]).toMatchObject({ id: p.pro.id, opinionRequested: true });
    expect(await proNotes()).toHaveLength(2);

    // Unsharing clears it
    await request().delete(`/documents/${docId}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    await request().put(`/documents/${docId}/share/${p.pro.id}`).set("Authorization", c.auth).expect(204);
    const after = await request()
      .get(`/pro/clients/${c.client.id}/documents`)
      .set("Authorization", p.auth)
      .expect(200);
    expect(after.body[0].opinionRequested).toBe(false);
  });

  it("cannot share with a professional the client never booked; other clients cannot see documents", async () => {
    const { c } = await bookedPair();
    const stranger = await createProfessional();
    const other = await createClient();
    const up = await request()
      .post("/documents")
      .set("Authorization", c.auth)
      .attach("file", PDF, "x.pdf")
      .expect(201);
    expect(
      (await request().put(`/documents/${up.body.id}/share/${stranger.pro.id}`).set("Authorization", c.auth))
        .body.error.code,
    ).toBe("NOT_BOOKED");
    await request().get(`/documents/${up.body.id}/url`).set("Authorization", other.auth).expect(404);
    await request().delete(`/documents/${up.body.id}`).set("Authorization", other.auth).expect(404);
  });

  it("expired signed links are refused", async () => {
    const { signFileToken } = await import("../src/providers/storage");
    const token = signFileToken("nope", "x.pdf", "application/pdf", -1);
    await request().get(`/files/${token}`).expect(404);
    await request()
      .get(`/files/tampered.${token.split(".")[1]}`)
      .expect(404);
  });

  it("second opinion booking requires a shared document", async () => {
    const { c, p } = await bookedPair();
    const day = addisDate(3);
    const body = {
      professionalId: p.pro.id,
      sessionType: "VIDEO",
      durationMinutes: 50,
      startsAt: addisInstant(day, "10:00"),
      currency: "ETB",
      secondOpinion: true,
    };
    expect((await request().post("/bookings").set("Authorization", c.auth).send(body)).body.error.code).toBe(
      "NO_SHARED_DOCUMENTS",
    );
    const up = await request()
      .post("/documents")
      .set("Authorization", c.auth)
      .attach("file", PDF, "dx.pdf")
      .expect(201);
    await request()
      .put(`/documents/${up.body.id}/share/${p.pro.id}`)
      .set("Authorization", c.auth)
      .expect(204);
    await request().post("/bookings").set("Authorization", c.auth).send(body).expect(201);
  });
});

describe("prescriptions (FR-20)", () => {
  const items = [
    { medicine: "Sertraline 50 mg", dose: "1 tablet", frequency: "Once daily", durationDays: 30 },
  ];

  it("a psychiatrist with a verified license issues a PDF prescription with a public check", async () => {
    const { c, p, s } = await bookedPair("PSYCHIATRIST");
    await db
      .insert(licenses)
      .values({ professionalId: p.pro.id, number: "MH-0001", issuedBy: "MoH", verifiedAt: new Date() });
    const rx = await request()
      .post("/prescriptions")
      .set("Authorization", p.auth)
      .send({ sessionId: s.id, items, notes: "Take after food" })
      .expect(201);
    const mine = await request().get("/prescriptions").set("Authorization", c.auth).expect(200);
    expect(mine.body[0]).toMatchObject({ licenseNumber: "MH-0001", status: "ISSUED", items });
    const pdf = await request()
      .get(`/prescriptions/${rx.body.id}/pdf`)
      .set("Authorization", c.auth)
      .expect(200);
    const file = await request().get(new URL(pdf.body.url).pathname).expect(200);
    expect(Buffer.from(file.body).subarray(0, 5).toString()).toBe("%PDF-");
    const check = await request().get(`/verify/prescriptions/${rx.body.verificationCode}`).expect(200);
    expect(check.body).toMatchObject({ valid: true, licenseNumber: "MH-0001" });
    expect(JSON.stringify(check.body)).not.toContain("Abebech"); // no patient name on the public page
    const [n] = await db.select().from(notifications).where(eq(notifications.userId, c.user.id));
    expect(n!.event).toBe("prescription_ready");
    expect(n!.body).not.toMatch(/prescri|medic/i); // discreet: "A new document is ready"
    // Not editable; can be cancelled with a reason
    await request().put(`/prescriptions/${rx.body.id}`).set("Authorization", p.auth).send({}).expect(405);
    await request()
      .post(`/prescriptions/${rx.body.id}/cancel`)
      .set("Authorization", p.auth)
      .send({ reason: "Wrong dose" })
      .expect(200);
    expect((await request().get(`/verify/prescriptions/${rx.body.verificationCode}`)).body.valid).toBe(false);
  });

  it("counselors cannot prescribe; unverified license is refused", async () => {
    const counselor = await bookedPair("COUNSELOR");
    expect(
      (
        await request()
          .post("/prescriptions")
          .set("Authorization", counselor.p.auth)
          .send({ sessionId: counselor.s.id, items })
      ).body.error.code,
    ).toBe("NOT_PSYCHIATRIST");
    const psych = await bookedPair("PSYCHIATRIST");
    await db.insert(licenses).values({ professionalId: psych.p.pro.id, number: "MH-9", issuedBy: "MoH" });
    expect(
      (
        await request()
          .post("/prescriptions")
          .set("Authorization", psych.p.auth)
          .send({ sessionId: psych.s.id, items })
      ).body.error.code,
    ).toBe("LICENSE_NOT_VERIFIED");
  });

  it("another professional cannot prescribe for someone else's session", async () => {
    const { s } = await bookedPair("PSYCHIATRIST");
    const other = await createProfessional({ type: "PSYCHIATRIST" });
    await db.update(professionals).set({ status: "APPROVED" }).where(eq(professionals.id, other.pro.id));
    await request()
      .post("/prescriptions")
      .set("Authorization", other.auth)
      .send({ sessionId: s.id, items })
      .expect(404);
  });
});
