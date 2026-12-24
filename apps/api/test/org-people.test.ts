// Organizations, stage O2: managers (email invitation, two-step login) and members (invite, accept, leave, remove).
import { and, eq } from "drizzle-orm";
import { authenticator } from "otplib";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db";
import { notifications, organizationStaff, organizations, users } from "../src/db/schema";
import { sentEmails } from "../src/providers/email";
import { PASSWORD, createClient, createProfessional, request, resetDb } from "./helpers";

beforeEach(resetDb);

/** An approved organization with its owner, made directly in the database. */
async function approvedOrg(status: "APPROVED" | "PENDING_REVIEW" = "APPROVED") {
  const owner = await createProfessional();
  const [org] = await db
    .insert(organizations)
    .values({
      slug: `org-${owner.pro.slug}`,
      name: "Tena Counseling Group",
      ownerProfessionalId: owner.pro.id,
      status,
      approvedAt: status === "APPROVED" ? new Date() : null,
    })
    .returning();
  await db
    .insert(organizationStaff)
    .values({ organizationId: org!.id, userId: owner.user.id, role: "OWNER" });
  return { owner, org: org! };
}

/** The token from the last invitation email sent to this address. */
function tokenFor(email: string): string {
  const mail = [...sentEmails].reverse().find((m) => m.to === email);
  const m = mail?.text.match(/\/org\/join\?token=([^\s]+)/);
  if (!m) throw new Error(`no invitation email to ${email}`);
  return decodeURIComponent(m[1]!);
}

describe("organization area (O2)", () => {
  it("is for the owner and managers only", async () => {
    const { owner, org } = await approvedOrg();
    const area = await request().get("/org").set("Authorization", owner.auth).expect(200);
    expect(area.body).toMatchObject({
      organization: { id: org.id, name: "Tena Counseling Group", status: "APPROVED" },
      role: "OWNER",
      counts: { activeMembers: 0, invitedMembers: 0, managers: 0, openManagerInvites: 0 },
    });
    const me = await request().get("/me").set("Authorization", owner.auth).expect(200);
    expect(me.body.organization).toMatchObject({ id: org.id, role: "OWNER", status: "APPROVED" });

    const other = await createProfessional();
    const none = await request().get("/org").set("Authorization", other.auth).expect(404);
    expect(none.body.error.code).toBe("ORG_NOT_FOUND");
    const c = await createClient();
    await request().get("/org").set("Authorization", c.auth).expect(403);
  });

  it("nobody can be invited before approval", async () => {
    const { owner } = await approvedOrg("PENDING_REVIEW");
    const pro = await createProfessional();
    const r = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: pro.user.email })
      .expect(409);
    expect(r.body.error.code).toBe("ORG_NOT_APPROVED");
  });
});

describe("members (O2)", () => {
  it("a professional is listed only after accepting, and can leave", async () => {
    const { owner, org } = await approvedOrg();
    const pro = await createProfessional();

    // By profile link
    const invited = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: `https://healconnect.et/professionals/${pro.pro.slug}?x=1` })
      .expect(201);
    expect(invited.body).toMatchObject({ professionalId: pro.pro.id, status: "INVITED", isOwner: false });
    const again = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: pro.user.email })
      .expect(409);
    expect(again.body.error.code).toBe("ALREADY_INVITED");
    const [n] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, pro.user.id), eq(notifications.event, "org_member_invited")));
    expect(n!.body).toContain("Tena Counseling Group");

    // The professional sees and accepts it
    const mine = await request().get("/pro/organizations").set("Authorization", pro.auth).expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0]).toMatchObject({ status: "INVITED", organization: { id: org.id } });
    const accepted = await request()
      .post(`/pro/organizations/${mine.body[0].id}/accept`)
      .set("Authorization", pro.auth)
      .expect(200);
    expect(accepted.body[0].status).toBe("ACTIVE");
    // Accepting twice is refused
    await request()
      .post(`/pro/organizations/${mine.body[0].id}/accept`)
      .set("Authorization", pro.auth)
      .expect(409);
    const joined = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, owner.user.id), eq(notifications.event, "org_member_joined")));
    expect(joined).toHaveLength(1);

    const list = await request().get("/org/members").set("Authorization", owner.auth).expect(200);
    expect(list.body.map((m: { status: string }) => m.status)).toEqual(["ACTIVE"]);

    // Another professional cannot act on this membership
    const stranger = await createProfessional();
    await request()
      .post(`/pro/organizations/${mine.body[0].id}/leave`)
      .set("Authorization", stranger.auth)
      .expect(404);

    await request()
      .post(`/pro/organizations/${mine.body[0].id}/leave`)
      .set("Authorization", pro.auth)
      .expect(200);
    const after = await request().get("/org/members").set("Authorization", owner.auth).expect(200);
    expect(after.body[0].status).toBe("LEFT");
    // Can be invited again later
    await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: pro.pro.slug })
      .expect(201);
  });

  it("only approved professionals; the owner can add themselves without an invitation", async () => {
    const { owner } = await approvedOrg();
    const pending = await createProfessional({ status: "PENDING_REVIEW" });
    const r = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: pending.user.email })
      .expect(409);
    expect(r.body.error.code).toBe("PRO_NOT_APPROVED");
    const missing = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: "nobody@nowhere.et" })
      .expect(404);
    expect(missing.body.error.code).toBe("PRO_NOT_FOUND");

    const self = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: owner.pro.slug })
      .expect(201);
    expect(self.body).toMatchObject({ status: "ACTIVE", isOwner: true });
  });

  it("invitations can be cancelled and members removed; declining is recorded", async () => {
    const { owner } = await approvedOrg();
    const a = await createProfessional();
    const b = await createProfessional();
    const inviteA = await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: a.user.email })
      .expect(201);
    await request().delete(`/org/members/${inviteA.body.id}`).set("Authorization", owner.auth).expect(204);
    expect((await request().get("/pro/organizations").set("Authorization", a.auth)).body).toEqual([]);

    await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: b.user.email })
      .expect(201);
    const [m] = (await request().get("/pro/organizations").set("Authorization", b.auth)).body;
    await request().post(`/pro/organizations/${m.id}/decline`).set("Authorization", b.auth).expect(200);
    const list = await request().get("/org/members").set("Authorization", owner.auth).expect(200);
    expect(list.body[0].status).toBe("DECLINED");

    await request()
      .post("/org/members")
      .set("Authorization", owner.auth)
      .send({ who: b.user.email })
      .expect(201);
    await request().post(`/pro/organizations/${m.id}/accept`).set("Authorization", b.auth).expect(200);
    await request().delete(`/org/members/${m.id}`).set("Authorization", owner.auth).expect(204);
    const removed = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, b.user.id), eq(notifications.event, "org_member_removed")));
    expect(removed).toHaveLength(1);
  });
});

describe("managers (O2)", () => {
  it("invited by email, set a password, must turn on two-step login, then run members but not managers", async () => {
    const { owner, org } = await approvedOrg();
    const email = "selam.manager@example.org";
    const inv = await request()
      .post("/org/managers/invites")
      .set("Authorization", owner.auth)
      .send({ name: "Selam Bekele", email: "Selam.Manager@Example.org" })
      .expect(201);
    expect(inv.body.invites).toHaveLength(1);
    expect(inv.body.invites[0]).toMatchObject({ email, name: "Selam Bekele", expired: false });
    const token = tokenFor(email);

    const info = await request().get(`/org-invites/${token}`).expect(200);
    expect(info.body).toEqual({ organizationName: "Tena Counseling Group", name: "Selam Bekele", email });

    // Weak password refused
    await request()
      .post(`/org-invites/${token}/accept`)
      .send({ name: "Selam", password: "short" })
      .expect(400);
    const accepted = await request()
      .post(`/org-invites/${token}/accept`)
      .send({ name: "Selam B.", password: PASSWORD })
      .expect(201);
    expect(accepted.body.twoFactorSetupRequired).toBe(true);
    // The link works once
    await request().get(`/org-invites/${token}`).expect(404);

    // Logging in asks for two-step setup first; phone and Google logins are closed to managers
    const login = await request().post("/auth/login").send({ email, password: PASSWORD }).expect(200);
    expect(login.body).toMatchObject({ twoFactorSetupRequired: true });
    expect(login.body.accessToken).toBeUndefined();
    const setup = await request().post("/auth/2fa/setup").send({ ticket: login.body.ticket }).expect(200);
    expect(setup.body.qr).toMatch(/^data:image\/png;base64,/);
    const session = await request()
      .post("/auth/2fa/enable")
      .send({ ticket: login.body.ticket, totp: authenticator.generate(setup.body.secret) })
      .expect(200);
    expect(session.body.user).toMatchObject({
      role: "ORG_MANAGER",
      organization: { id: org.id, role: "MANAGER" },
    });
    const mauth = `Bearer ${session.body.accessToken}`;

    const area = await request().get("/org").set("Authorization", mauth).expect(200);
    expect(area.body).toMatchObject({ role: "MANAGER", twoFactorEnabled: true });
    // Managers invite members…
    const pro = await createProfessional();
    await request()
      .post("/org/members")
      .set("Authorization", mauth)
      .send({ who: pro.user.email })
      .expect(201);
    // …but cannot change managers, and never reach the professional portal
    const refused = await request()
      .post("/org/managers/invites")
      .set("Authorization", mauth)
      .send({ name: "Another", email: "another@example.org" })
      .expect(403);
    expect(refused.body.error.code).toBe("ORG_OWNER_ONLY");
    await request().get("/org/application").set("Authorization", mauth).expect(403);
    await request().get("/pro/organizations").set("Authorization", mauth).expect(403);

    const managers = await request().get("/org/managers").set("Authorization", owner.auth).expect(200);
    expect(managers.body.staff.map((s: { role: string; name: string }) => [s.role, s.name])).toEqual([
      ["OWNER", owner.pro.fullName],
      ["MANAGER", "Selam B."],
    ]);
    expect(managers.body.invites).toEqual([]);

    // Removing a manager closes the account
    const managerId = managers.body.staff[1].userId;
    await request().delete(`/org/managers/${managerId}`).set("Authorization", owner.auth).expect(204);
    const [u] = await db.select().from(users).where(eq(users.id, managerId));
    expect(u!.isActive).toBe(false);
    await request().post("/auth/login").send({ email, password: PASSWORD }).expect(401);
  });

  it("an email with an account cannot be invited; a new invitation replaces the old link", async () => {
    const { owner } = await approvedOrg();
    const c = await createClient();
    const taken = await request()
      .post("/org/managers/invites")
      .set("Authorization", owner.auth)
      .send({ name: "Client Person", email: c.user.email })
      .expect(409);
    expect(taken.body.error.code).toBe("EMAIL_TAKEN");

    const email = "abebe@example.org";
    await request()
      .post("/org/managers/invites")
      .set("Authorization", owner.auth)
      .send({ name: "Abebe", email })
      .expect(201);
    const first = tokenFor(email);
    const second = await request()
      .post("/org/managers/invites")
      .set("Authorization", owner.auth)
      .send({ name: "Abebe", email })
      .expect(201);
    expect(second.body.invites).toHaveLength(1);
    const bad = await request().get(`/org-invites/${first}`).expect(404);
    expect(bad.body.error.code).toBe("INVITE_INVALID");
    await request()
      .get(`/org-invites/${tokenFor(email)}`)
      .expect(200);

    // Cancelled invitation stops working
    await request()
      .delete(`/org/managers/invites/${second.body.invites[0].id}`)
      .set("Authorization", owner.auth)
      .expect(204);
    await request()
      .get(`/org-invites/${tokenFor(email)}`)
      .expect(404);
  });
});
