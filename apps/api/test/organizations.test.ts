// Organizations, stage O1 (docs/organizations-plan.md): apply, upload documents, submit, admin review.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { auditLogs, notifications, organizations } from "../src/db/schema";
import { createClient, createProfessional, createStaff, request, resetDb } from "./helpers";

beforeEach(resetDb);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

const DETAILS = {
  description:
    "A group of licensed counselors and psychologists offering online sessions in Amharic and English.",
  languages: ["am", "en"],
  phone: "0911 22 33 44",
  email: "Hello@Example.org",
  payout: { method: "BANK", accountName: "Tena Group", accountNumber: "1000123456789", bankName: "CBE" },
};

async function startOrg() {
  const p = await createProfessional();
  const created = await request()
    .post("/org/application")
    .set("Authorization", p.auth)
    .send({ name: "Tena Counseling Group" })
    .expect(201);
  return { p, org: created.body };
}

async function readyToSubmit() {
  const s = await startOrg();
  await request().put("/org/application").set("Authorization", s.p.auth).send(DETAILS).expect(200);
  await request()
    .post("/org/application/documents")
    .set("Authorization", s.p.auth)
    .field("kind", "ORG_LICENSE")
    .attach("file", PDF, "licence.pdf")
    .expect(201);
  return s;
}

describe("organization application (O1)", () => {
  it("an approved professional starts one organization; others cannot", async () => {
    const { p, org } = await startOrg();
    expect(org).toMatchObject({
      name: "Tena Counseling Group",
      slug: "tena-counseling-group",
      status: "DRAFT",
    });
    expect(org.missing).toEqual(["description", "languages", "phone", "email", "payout", "documents"]);
    // One each
    const again = await request()
      .post("/org/application")
      .set("Authorization", p.auth)
      .send({ name: "Second" })
      .expect(409);
    expect(again.body.error.code).toBe("ORG_EXISTS");
    // Not yet approved professionals cannot
    const pending = await createProfessional({ status: "PENDING_REVIEW" });
    const refused = await request()
      .post("/org/application")
      .set("Authorization", pending.auth)
      .send({ name: "Too Early Group" })
      .expect(409);
    expect(refused.body.error.code).toBe("PRO_NOT_APPROVED");
    // Clients cannot
    const c = await createClient();
    await request().get("/org/application").set("Authorization", c.auth).expect(403);
    // The same name gets its own address
    const other = await createProfessional();
    const second = await request()
      .post("/org/application")
      .set("Authorization", other.auth)
      .send({ name: "Tena Counseling Group" })
      .expect(201);
    expect(second.body.slug).not.toBe("tena-counseling-group");
  });

  it("saves details as a draft, keeps the account number encrypted, and submits only when complete", async () => {
    const { p, org } = await startOrg();
    const incomplete = await request()
      .post("/org/application/submit")
      .set("Authorization", p.auth)
      .expect(400);
    expect(incomplete.body.error.code).toBe("ORG_INCOMPLETE");

    const saved = await request()
      .put("/org/application")
      .set("Authorization", p.auth)
      .send(DETAILS)
      .expect(200);
    expect(saved.body).toMatchObject({
      phone: "+251911223344",
      email: "hello@example.org",
      payout: {
        method: "BANK",
        accountName: "Tena Group",
        accountNumberMasked: "•••• 6789",
        bankName: "CBE",
      },
      missing: ["documents"],
    });
    expect(JSON.stringify(saved.body)).not.toContain("1000123456789");
    const [row] = await db.select().from(organizations).where(eq(organizations.id, org.id));
    expect(row!.payoutAccountNumberEncrypted).not.toContain("1000123456789");

    // Description too short is refused with the rule
    await request()
      .put("/org/application")
      .set("Authorization", p.auth)
      .send({ description: "Too short" })
      .expect(400);

    const doc = await request()
      .post("/org/application/documents")
      .set("Authorization", p.auth)
      .field("kind", "ORG_REGISTRATION")
      .attach("file", PDF, "registration.pdf")
      .expect(201);
    const url = await request()
      .get(`/org/application/documents/${doc.body.id}/url`)
      .set("Authorization", p.auth)
      .expect(200);
    expect(url.body.expiresInSeconds).toBe(300);

    const sent = await request().post("/org/application/submit").set("Authorization", p.auth).expect(200);
    expect(sent.body).toMatchObject({ status: "PENDING_REVIEW", missing: [] });
    // Locked while it is reviewed
    const locked = await request()
      .put("/org/application")
      .set("Authorization", p.auth)
      .send({ description: DETAILS.description })
      .expect(409);
    expect(locked.body.error.code).toBe("ORG_LOCKED");
    await request()
      .delete(`/org/application/documents/${doc.body.id}`)
      .set("Authorization", p.auth)
      .expect(409);
  });

  it("other professionals cannot open someone else's files", async () => {
    const { p } = await readyToSubmit();
    const mine = await request().get("/org/application").set("Authorization", p.auth).expect(200);
    const other = await createProfessional();
    await request()
      .get(`/org/application/documents/${mine.body.documents[0].id}/url`)
      .set("Authorization", other.auth)
      .expect(404);
    // Organization files are not reachable through the client documents route either
    const c = await createClient();
    await request()
      .get(`/documents/${mine.body.documents[0].id}/url`)
      .set("Authorization", c.auth)
      .expect(404);
  });
});

describe("organization review (O1)", () => {
  it("admin asks for more, owner answers, admin approves; every step is recorded and the owner is told", async () => {
    const { p, org } = await readyToSubmit();
    await request().post("/org/application/submit").set("Authorization", p.auth).expect(200);
    const admin = await createStaff("ADMIN");

    const queue = await request()
      .get("/admin/organizations")
      .query({ status: "PENDING_REVIEW" })
      .set("Authorization", admin.auth)
      .expect(200);
    expect(queue.body.items).toHaveLength(1);
    expect(queue.body.items[0]).toMatchObject({ id: org.id, documentCount: 1 });

    const detail = await request()
      .get(`/admin/organizations/${org.id}`)
      .set("Authorization", admin.auth)
      .expect(200);
    expect(detail.body.documents[0].url).toBeTruthy();
    expect(detail.body.owner.professionalId).toBe(p.pro.id);
    expect(detail.body.payout.accountNumberMasked).toBe("•••• 6789");

    // A reason is required to ask
    await request()
      .post(`/admin/organizations/${org.id}/request-info`)
      .set("Authorization", admin.auth)
      .expect(400);
    await request()
      .post(`/admin/organizations/${org.id}/request-info`)
      .set("Authorization", admin.auth)
      .send({ reason: "Please add your trade licence." })
      .expect(200);
    const asked = await request().get("/org/application").set("Authorization", p.auth).expect(200);
    expect(asked.body).toMatchObject({ status: "NEEDS_INFO", reviewNote: "Please add your trade licence." });

    // The owner can work on it again, then resubmits
    await request()
      .post("/org/application/documents")
      .set("Authorization", p.auth)
      .field("kind", "ORG_LICENSE")
      .attach("file", PDF, "trade-licence.pdf")
      .expect(201);
    await request().post("/org/application/submit").set("Authorization", p.auth).expect(200);

    // Approving twice is refused (the second time it is no longer waiting)
    await request()
      .post(`/admin/organizations/${org.id}/approve`)
      .set("Authorization", admin.auth)
      .expect(200);
    const twice = await request()
      .post(`/admin/organizations/${org.id}/approve`)
      .set("Authorization", admin.auth)
      .expect(409);
    expect(twice.body.error.code).toBe("INVALID_STATUS");

    const approved = await request().get("/org/application").set("Authorization", p.auth).expect(200);
    expect(approved.body).toMatchObject({ status: "APPROVED", reviewNote: null });
    expect(approved.body.approvedAt).toBeTruthy();

    // After approval the name and payout account are locked; the description is not
    await request()
      .put("/org/application")
      .set("Authorization", p.auth)
      .send({ name: "New Name Group" })
      .expect(409);
    await request()
      .put("/org/application")
      .set("Authorization", p.auth)
      .send({ description: `${DETAILS.description} Now also on weekends.` })
      .expect(200);

    const after = await request()
      .get(`/admin/organizations/${org.id}`)
      .set("Authorization", admin.auth)
      .expect(200);
    expect(after.body.history.map((h: { decision: string }) => h.decision)).toEqual([
      "APPROVED",
      "SUBMITTED",
      "NEEDS_INFO",
      "SUBMITTED",
    ]);
    const told = await db.select().from(notifications).where(eq(notifications.userId, p.user.id));
    expect(told.map((n) => n.event).sort()).toEqual(["org_approved", "org_needs_info"]);
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, org.id));
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining([
        "organization.request-info",
        "organization.approve",
        "organization.view_application",
      ]),
    );
  });

  it("reject needs a reason; suspend and reactivate only from the right status", async () => {
    const { p, org } = await readyToSubmit();
    await request().post("/org/application/submit").set("Authorization", p.auth).expect(200);
    const admin = await createStaff("ADMIN");
    await request()
      .post(`/admin/organizations/${org.id}/reject`)
      .set("Authorization", admin.auth)
      .expect(400);
    // Suspending something not approved is refused
    await request()
      .post(`/admin/organizations/${org.id}/suspend`)
      .set("Authorization", admin.auth)
      .send({ reason: "x" })
      .expect(409);
    await request()
      .post(`/admin/organizations/${org.id}/approve`)
      .set("Authorization", admin.auth)
      .expect(200);
    await request()
      .post(`/admin/organizations/${org.id}/suspend`)
      .set("Authorization", admin.auth)
      .send({ reason: "Licence expired" })
      .expect(200);
    const suspended = await request().get("/org/application").set("Authorization", p.auth).expect(200);
    expect(suspended.body).toMatchObject({ status: "SUSPENDED", reviewNote: "Licence expired" });
    await request()
      .post(`/admin/organizations/${org.id}/reactivate`)
      .set("Authorization", admin.auth)
      .expect(200);
    const back = await request().get("/org/application").set("Authorization", p.auth).expect(200);
    expect(back.body.status).toBe("APPROVED");
  });

  it("drafts stay out of the admin list; support agents cannot review", async () => {
    await startOrg();
    const admin = await createStaff("ADMIN");
    const all = await request().get("/admin/organizations").set("Authorization", admin.auth).expect(200);
    expect(all.body.items).toHaveLength(0);
    const agent = await createStaff("SUPPORT_AGENT");
    await request().get("/admin/organizations").set("Authorization", agent.auth).expect(403);
  });

  it("a professional who owns an organization cannot be deleted", async () => {
    const { p } = await startOrg();
    const admin = await createStaff("ADMIN");
    const res = await request()
      .delete(`/admin/professionals/${p.pro.id}`)
      .set("Authorization", admin.auth)
      .expect(409);
    expect(res.body.error.code).toBe("HAS_ORGANIZATION");
  });
});
