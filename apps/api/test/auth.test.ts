// Prompt 4 tests: login, OTP, refresh, role checks, anonymous sign-up, 2FA for staff.
import { and, eq, isNotNull } from "drizzle-orm";
import { authenticator } from "otplib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../src/db";
import { clients, otpCodes, refreshTokens, users } from "../src/db/schema";
import { mockSms, SmsError } from "../src/providers/sms";
import { PASSWORD, createClient, createProfessional, createStaff, request, resetDb } from "./helpers";

const lastCode = (phone: string) => {
  const msg = [...mockSms.sent].reverse().find((m) => m.to === phone);
  return msg?.text.match(/\b(\d{6})\b/)?.[1];
};
const cookieFrom = (res: { headers: Record<string, unknown> }) =>
  ((res.headers["set-cookie"] as string[] | undefined) ?? [])
    .find((c) => c.startsWith("hc_rt="))
    ?.split(";")[0];

beforeEach(resetDb);

describe("phone OTP sign-up and login (FR-12, FR-16)", () => {
  it("signs up anonymously with a nickname only", async () => {
    const phone = "+251911111111";
    await request().post("/auth/otp/request").send({ phone, purpose: "SIGNUP" }).expect(200);
    const code = lastCode(phone)!;
    expect(code).toMatch(/^\d{6}$/);
    // SMS is discreet
    expect(mockSms.sent.at(-1)!.text).not.toMatch(/mental|therapy|psych/i);

    const res = await request()
      .post("/auth/otp/verify")
      .send({ phone, code, nickname: "Sunrise", consent: true })
      .expect(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.client.nickname).toBe("Sunrise");
    expect(res.body.user.client.isAnonymous).toBe(true);
    expect(res.body.user.client.fullName).toBeNull();
    expect(cookieFrom(res)).toBeTruthy();
  });

  it("asks for a profile when a new number verifies without nickname", async () => {
    const phone = "+251911111112";
    await request().post("/auth/otp/request").send({ phone }).expect(200);
    const res = await request()
      .post("/auth/otp/verify")
      .send({ phone, code: lastCode(phone) })
      .expect(200);
    expect(res.body.needsProfile).toBe(true);
    const done = await request()
      .post("/auth/otp/complete")
      .send({ signupTicket: res.body.signupTicket, nickname: "Hope", consent: true })
      .expect(201);
    expect(done.body.user.phone).toBe(phone);
    expect(done.body.user.client.isAnonymous).toBe(true);
    await request()
      .post("/auth/otp/complete")
      .send({ signupTicket: res.body.signupTicket, nickname: "Again", consent: true })
      .expect(409);
  });

  it("rejects a wrong code and locks after 5 tries", async () => {
    const phone = "+251911111113";
    await request().post("/auth/otp/request").send({ phone }).expect(200);
    for (let i = 0; i < 5; i++) {
      const r = await request().post("/auth/otp/verify").send({ phone, code: "000000" });
      expect(r.status).toBe(400);
    }
    const locked = await request()
      .post("/auth/otp/verify")
      .send({ phone, code: lastCode(phone) });
    expect(locked.body.error.code).toBe("OTP_LOCKED");
  });

  it("does not send a new code within 60 seconds", async () => {
    const phone = "+251911111114";
    await request().post("/auth/otp/request").send({ phone }).expect(200);
    const second = await request().post("/auth/otp/request").send({ phone }).expect(200);
    expect(second.body.resendInSeconds).toBeGreaterThan(50);
    const rows = await db.select().from(otpCodes).where(eq(otpCodes.phone, phone));
    expect(rows).toHaveLength(1);
  });

  it("an SMS that fails is reported clearly, and the user can ask again at once", async () => {
    const phone = "+251911111115";
    const send = vi.spyOn(mockSms, "send");
    send.mockRejectedValueOnce(new SmsError("SMSEthiopia server error (503)", "PROVIDER_DOWN", true));
    const down = await request().post("/auth/otp/request").send({ phone }).expect(503);
    expect(down.body.error.code).toBe("SMS_UNAVAILABLE");
    expect(await db.select().from(otpCodes).where(eq(otpCodes.phone, phone))).toHaveLength(0);

    send.mockRejectedValueOnce(new SmsError("Ethio Telecom numbers only", "UNSUPPORTED_NUMBER", false));
    const bad = await request().post("/auth/otp/request").send({ phone }).expect(400);
    expect(bad.body.error.code).toBe("SMS_UNSUPPORTED_NUMBER");

    // No 60-second wait for codes that never arrived
    await request().post("/auth/otp/request").send({ phone }).expect(200);
    expect(lastCode(phone)).toMatch(/^\d{6}$/);
    send.mockRestore();
  });

  it("accepts international numbers for the diaspora (FR-26)", async () => {
    await request().post("/auth/otp/request").send({ phone: "+12025550123" }).expect(200);
    await request().post("/auth/otp/request").send({ phone: "0911" }).expect(400);
  });
});

describe("email sign-up and login", () => {
  it("signs up, logs in, and returns consistent error JSON", async () => {
    await request()
      .post("/auth/signup/email")
      .send({ email: "new@test.et", password: PASSWORD, nickname: "Calm", consent: true })
      .expect(201);
    const ok = await request()
      .post("/auth/login")
      .send({ email: "new@test.et", password: PASSWORD })
      .expect(200);
    expect(ok.body.user.role).toBe("CLIENT");
    const bad = await request()
      .post("/auth/login")
      .send({ email: "new@test.et", password: "wrong" })
      .expect(401);
    expect(bad.body).toEqual({ error: { code: "INVALID_CREDENTIALS", message: expect.any(String) } });
    const unknown = await request()
      .post("/auth/login")
      .send({ email: "nobody@test.et", password: "wrong" })
      .expect(401);
    expect(unknown.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("requires consent and a valid password", async () => {
    const r = await request()
      .post("/auth/signup/email")
      .send({ email: "x@test.et", password: "short", nickname: "Calm", consent: true });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe("VALIDATION_ERROR");
    await request()
      .post("/auth/signup/email")
      .send({ email: "y@test.et", password: PASSWORD, nickname: "Calm" })
      .expect(400);
  });

  it("does not reveal whether an email exists on password reset", async () => {
    const a = await request().post("/auth/password/forgot").send({ email: "nobody@test.et" }).expect(200);
    const { user } = await createClient();
    const b = await request().post("/auth/password/forgot").send({ email: user.email }).expect(200);
    expect(a.body).toEqual(b.body);
  });
});

/** Moves "replaced at" past the grace period, as if the old token came back minutes later. */
async function ageReplacedTokens(userId: string) {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date(Date.now() - 60_000) })
    .where(and(eq(refreshTokens.userId, userId), isNotNull(refreshTokens.revokedAt)));
}

describe("refresh tokens", () => {
  it("rotates the refresh token and detects reuse", async () => {
    const { user } = await createClient();
    const login = await request()
      .post("/auth/login")
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    const c1 = cookieFrom(login)!;
    const r1 = await request().post("/auth/refresh").set("Cookie", c1).expect(200);
    expect(r1.body.accessToken).toBeTruthy();
    const c2 = cookieFrom(r1)!;
    expect(c2).not.toBe(c1);
    // Reusing the old token after the short grace period revokes the whole family
    await ageReplacedTokens(user.id);
    await request().post("/auth/refresh").set("Cookie", c1).expect(401);
    await request().post("/auth/refresh").set("Cookie", c2).expect(401);
  });

  it("two tabs refreshing with the same token both stay logged in (WEB-18)", async () => {
    const { user } = await createClient();
    const login = await request().post("/auth/login").send({ email: user.email, password: PASSWORD });
    const c = cookieFrom(login)!;
    const tabA = await request().post("/auth/refresh").set("Cookie", c).expect(200);
    const tabB = await request().post("/auth/refresh").set("Cookie", c).expect(200);
    // Both new tokens keep working
    await request().post("/auth/refresh").set("Cookie", cookieFrom(tabA)!).expect(200);
    await request().post("/auth/refresh").set("Cookie", cookieFrom(tabB)!).expect(200);
  });

  it("a replaced token is not accepted again once the user has logged out (WEB-18)", async () => {
    const { user } = await createClient();
    const login = await request().post("/auth/login").send({ email: user.email, password: PASSWORD });
    const c1 = cookieFrom(login)!;
    const r1 = await request().post("/auth/refresh").set("Cookie", c1).expect(200);
    await request().post("/auth/logout").set("Cookie", cookieFrom(r1)!).expect(204);
    await request().post("/auth/refresh").set("Cookie", c1).expect(401);
  });

  it("logout revokes the refresh token", async () => {
    const { user } = await createClient();
    const login = await request().post("/auth/login").send({ email: user.email, password: PASSWORD });
    const c = cookieFrom(login)!;
    await request().post("/auth/logout").set("Cookie", c).expect(204);
    await request().post("/auth/refresh").set("Cookie", c).expect(401);
  });
});

describe("staff two-factor (FR-08)", () => {
  it("forces 2FA setup on first admin login, then requires the code", async () => {
    const { user } = await createStaff("ADMIN", false);
    const first = await request()
      .post("/auth/login")
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    expect(first.body.twoFactorSetupRequired).toBe(true);
    expect(first.body.accessToken).toBeUndefined();
    const setup = await request().post("/auth/2fa/setup").send({ ticket: first.body.ticket }).expect(200);
    const enabled = await request()
      .post("/auth/2fa/enable")
      .send({ ticket: first.body.ticket, totp: authenticator.generate(setup.body.secret) })
      .expect(200);
    expect(enabled.body.accessToken).toBeTruthy();

    const second = await request()
      .post("/auth/login")
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    expect(second.body.twoFactorRequired).toBe(true);
    await request().post("/auth/2fa/verify").send({ ticket: second.body.ticket, totp: "123456" }).expect(401);
    const ok = await request()
      .post("/auth/2fa/verify")
      .send({ ticket: second.body.ticket, totp: authenticator.generate(setup.body.secret) })
      .expect(200);
    expect(ok.body.user.role).toBe("ADMIN");
  });

  it("staff cannot log in with phone OTP", async () => {
    const { user } = await createStaff("SUPPORT_AGENT");
    await db.update(users).set({ phone: "+251911999999" }).where(eq(users.id, user.id));
    await request().post("/auth/otp/request").send({ phone: "+251911999999" });
    const res = await request()
      .post("/auth/otp/verify")
      .send({ phone: "+251911999999", code: lastCode("+251911999999") });
    expect(res.status).toBe(401);
  });
});

describe("role checks and profile", () => {
  it("blocks requests without a token and with the wrong role", async () => {
    await request().get("/me").expect(401);
    const pro = await createProfessional();
    await request().get("/me/family").set("Authorization", pro.auth).expect(403);
  });

  it("professional application starts as DRAFT (not public)", async () => {
    const res = await request()
      .post("/auth/pro/signup")
      .send({
        email: "doc@test.et",
        password: PASSWORD,
        fullName: "Dr Test",
        phone: "+251911222333",
        consent: true,
      })
      .expect(201);
    expect(res.body.user.role).toBe("PROFESSIONAL");
    expect(res.body.user.professional.status).toBe("DRAFT");
  });

  it("manages family members and hides other clients' members", async () => {
    const a = await createClient();
    const b = await createClient();
    const created = await request()
      .post("/me/family")
      .set("Authorization", a.auth)
      .send({ name: "Mom", relationship: "PARENT", birthYear: 1960 })
      .expect(201);
    await request()
      .put(`/me/family/${created.body.id}`)
      .set("Authorization", b.auth)
      .send({ name: "Other person", relationship: "OTHER" })
      .expect(404);
    await request().delete(`/me/family/${created.body.id}`).set("Authorization", b.auth).expect(404);
    const list = await request().get("/me/family").set("Authorization", a.auth).expect(200);
    expect(list.body).toHaveLength(1);
    await request().delete(`/me/family/${created.body.id}`).set("Authorization", a.auth).expect(204);
  });

  it("deletes the account and personal data", async () => {
    const a = await createClient();
    await request().delete("/me").set("Authorization", a.auth).expect(204);
    const [u] = await db.select().from(users).where(eq(users.id, a.user.id));
    expect(u!.email).toBeNull();
    expect(u!.phone).toBeNull();
    expect(u!.isActive).toBe(false);
    const [c] = await db.select().from(clients).where(eq(clients.id, a.client.id));
    expect(c!.fullName).toBeNull();
    await request().post("/auth/login").send({ email: a.user.email, password: PASSWORD }).expect(401);
  });
});
