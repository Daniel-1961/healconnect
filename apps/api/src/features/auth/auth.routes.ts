// /auth routes (Prompt 4: FR-08, FR-12, FR-16, FR-21).
import {
  emailLoginSchema,
  emailSignupSchema,
  googleLoginSchema,
  timezoneSchema,
  otpRequestSchema,
  otpVerifySchema,
  passwordResetRequestSchema,
  passwordResetSchema,
  professionalSignupSchema,
} from "@healconnect/shared";
import { and, eq, gt, isNull } from "drizzle-orm";
import { type Request, type Response, Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { config, isTest } from "../../config";
import { db } from "../../db";
import { passwordResetTokens, users } from "../../db/schema";
import { audit } from "../../lib/audit";
import { randomToken, sha256 } from "../../lib/crypto";
import { badRequest, conflict, unauthorized } from "../../lib/errors";
import {
  signSignupTicket,
  signTwoFactorTicket,
  verifySignupTicket,
  verifyTwoFactorTicket,
} from "../../lib/jwt";
import { ah, parse } from "../../lib/validate";
import { sendEmail } from "../../providers/email";
import {
  REFRESH_COOKIE,
  checkPassword,
  checkTotp,
  clearRefreshCookie,
  createClientUser,
  createProfessionalUser,
  encryptTotpSecret,
  getMe,
  hashPassword,
  needsTwoFactor,
  issueTokens,
  newTotpSecret,
  requestOtp,
  revokeAllForUser,
  revokeRefreshToken,
  rotateRefreshToken,
  setRefreshCookie,
  verifyGoogleIdToken,
  verifyOtp,
} from "./auth.service";
import { requireAuth } from "../../middleware/auth";
import type { Role } from "@healconnect/shared";

export const authRouter = Router();

// Rate limits (WEB-32). Session restore and log out are kept apart from the strict limits: the apps call
// refresh on every page load, and many people share one internet address on mobile networks and in offices.
const WINDOW_MS = 15 * 60_000;
const TOO_MANY = { error: { code: "RATE_LIMITED", message: "Too many tries. Please wait 15 minutes." } };
const limiter = (limit: number, extra: Parameters<typeof rateLimit>[0] = {}) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit: isTest ? 10_000 : limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: TOO_MANY,
    ...extra,
  });

/** Password and code checks: only failed attempts count, per internet address. 30 by default. */
const credentialLimiter = limiter(config.AUTH_RATE_LIMIT, { skipSuccessfulRequests: true });
/** The same checks per account (email or phone), so guessing one account is slow from any number of addresses. */
const accountLimiter = limiter(10, {
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const b = (req.body ?? {}) as { email?: unknown; phone?: unknown };
    const id =
      typeof b.email === "string"
        ? b.email.trim().toLowerCase()
        : typeof b.phone === "string"
          ? b.phone.trim()
          : "";
    return id ? `account:${id}` : `ip:${req.ip}`;
  },
});
/** Requests that send an SMS or email, or create an account: every request counts. */
const sendLimiter = limiter(config.AUTH_RATE_LIMIT);
/** Session restore and log out: generous, only against floods. */
const sessionLimiter = limiter(300);

authRouter.use(
  [
    "/auth/login",
    "/auth/2fa/verify",
    "/auth/2fa/enable",
    "/auth/otp/verify",
    "/auth/password/reset",
    "/auth/google",
  ],
  credentialLimiter,
);
authRouter.use(["/auth/login", "/auth/otp/verify"], accountLimiter);
authRouter.use(
  [
    "/auth/otp/request",
    "/auth/otp/complete",
    "/auth/signup/email",
    "/auth/pro/signup",
    "/auth/password/forgot",
    "/auth/2fa/setup",
  ],
  sendLimiter,
);
authRouter.use(["/auth/refresh", "/auth/logout", "/auth/logout-all"], sessionLimiter);

async function sendSession(req: Request, res: Response, userId: string) {
  const { accessToken, refreshToken } = await issueTokens(userId, req.headers["user-agent"]);
  setRefreshCookie(res, refreshToken);
  const user = await getMe(userId);
  // Mobile apps have no cookies: they read the refresh token from the body (X-Client: mobile).
  const mobile = req.headers["x-client"] === "mobile";
  res.json({ accessToken, user, ...(mobile ? { refreshToken } : {}) });
}

// ---------- Phone OTP (sign up and log in) ----------
authRouter.post(
  "/auth/otp/request",
  ah(async (req, res) => {
    const { phone, purpose } = parse(otpRequestSchema, req.body);
    const r = await requestOtp(phone, purpose);
    res.json({ sent: true, ...r });
  }),
);

authRouter.post(
  "/auth/otp/verify",
  ah(async (req, res) => {
    const input = parse(otpVerifySchema, req.body);
    await verifyOtp(input.phone, input.code);
    let [user] = await db.select().from(users).where(eq(users.phone, input.phone)).limit(1);
    if (user && needsTwoFactor(user.role as Role))
      throw unauthorized("Staff must log in with email and two-step check", "STAFF_EMAIL_LOGIN_ONLY");
    if (!user) {
      // New user: needs a nickname and consent to finish sign-up (FR-16)
      if (!input.nickname || !input.consent) {
        // Phone is verified: give a 15-minute ticket to finish the profile without a second code.
        res.status(200).json({ needsProfile: true, signupTicket: signSignupTicket(input.phone) });
        return;
      }
      user = await createClientUser({
        phone: input.phone,
        nickname: input.nickname,
        fullName: input.fullName,
        isAnonymous: !input.fullName,
        language: input.language,
        consent: input.consent,
      });
      await audit(req, "client.signup", "user", user.id, { method: "otp" }, user.id);
    }
    if (user.twoFactorEnabled) {
      res.json({ twoFactorRequired: true, ticket: signTwoFactorTicket(user.id) });
      return;
    }
    await sendSession(req, res, user.id);
  }),
);

const completeSchema = z.object({
  signupTicket: z.string().min(10),
  nickname: z.string().trim().min(2).max(40),
  fullName: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  isAnonymous: z.boolean().default(true),
  language: z.enum(["en", "am", "om"]).optional(),
  timezone: timezoneSchema.optional(),
  consent: z.literal(true),
});

authRouter.post(
  "/auth/otp/complete",
  ah(async (req, res) => {
    const input = parse(completeSchema, req.body);
    let phone: string;
    try {
      phone = verifySignupTicket(input.signupTicket);
    } catch {
      throw unauthorized("Please verify your phone again", "TICKET_INVALID");
    }
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1);
    if (exists) throw conflict("This phone number already has an account. Please log in.", "PHONE_TAKEN");
    const user = await createClientUser({ ...input, phone, consent: true });
    await audit(req, "client.signup", "user", user.id, { method: "otp" }, user.id);
    res.status(201);
    await sendSession(req, res, user.id);
  }),
);

// ---------- Email ----------
authRouter.post(
  "/auth/signup/email",
  ah(async (req, res) => {
    const input = parse(emailSignupSchema, req.body);
    const [exists] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (exists) throw conflict("An account with this email already exists. Please log in.", "EMAIL_TAKEN");
    const user = await createClientUser({
      email: input.email,
      passwordHash: await hashPassword(input.password),
      nickname: input.nickname,
      fullName: input.fullName,
      isAnonymous: input.isAnonymous,
      language: input.language,
      timezone: input.timezone, // WEB-04: reminders in the client's own time
      consent: input.consent,
    });
    await audit(req, "client.signup", "user", user.id, { method: "email" }, user.id);
    res.status(201);
    await sendSession(req, res, user.id);
  }),
);

authRouter.post(
  "/auth/login",
  ah(async (req, res) => {
    const { email, password, totp } = parse(emailLoginSchema, req.body);
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    // Same message and similar timing for unknown email and wrong password
    const ok = await checkPassword(
      password,
      user?.passwordHash ?? "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv",
    );
    if (!user || !ok || !user.isActive || user.deletedAt)
      throw unauthorized("Email or password is not correct", "INVALID_CREDENTIALS");

    const staff = needsTwoFactor(user.role as Role);
    // Staff and organization managers: two-factor is mandatory (FR-08). Others: only if they turned it on.
    if (staff && !user.twoFactorEnabled) {
      res.json({ twoFactorSetupRequired: true, ticket: signTwoFactorTicket(user.id) });
      return;
    }
    if (user.twoFactorEnabled) {
      if (!totp) {
        res.json({ twoFactorRequired: true, ticket: signTwoFactorTicket(user.id) });
        return;
      }
      if (!checkTotp(user.twoFactorSecretEncrypted, totp))
        throw unauthorized("The code is not correct", "TOTP_INVALID");
    }
    await audit(req, "auth.login", "user", user.id, { role: user.role }, user.id);
    await sendSession(req, res, user.id);
  }),
);

const ticketSchema = z.object({
  ticket: z.string().min(10),
  totp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});

function userIdFromTicket(ticket: string): string {
  try {
    return verifyTwoFactorTicket(ticket);
  } catch {
    throw unauthorized("Please log in again", "TICKET_INVALID");
  }
}

authRouter.post(
  "/auth/2fa/verify",
  ah(async (req, res) => {
    const { ticket, totp } = parse(ticketSchema, req.body);
    const userId = userIdFromTicket(ticket);
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user?.twoFactorEnabled || !totp || !checkTotp(user.twoFactorSecretEncrypted, totp)) {
      throw unauthorized("The code is not correct", "TOTP_INVALID");
    }
    await audit(req, "auth.login", "user", user.id, { role: user.role, twoFactor: true }, user.id);
    await sendSession(req, res, user.id);
  }),
);

/** First staff login: create a TOTP secret (returned once) using the ticket. */
authRouter.post(
  "/auth/2fa/setup",
  ah(async (req, res) => {
    const { ticket } = parse(ticketSchema, req.body);
    const userId = userIdFromTicket(ticket);
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw unauthorized();
    if (user.twoFactorEnabled) throw badRequest("Two-step login is already on", "TWO_FACTOR_ALREADY_ON");
    const { secret, otpauthUrl, qr } = await newTotpSecret(user.email ?? user.id);
    await db
      .update(users)
      .set({ twoFactorSecretEncrypted: encryptTotpSecret(secret) })
      .where(eq(users.id, user.id));
    res.json({ secret, otpauthUrl, qr });
  }),
);

authRouter.post(
  "/auth/2fa/enable",
  ah(async (req, res) => {
    const { ticket, totp } = parse(ticketSchema, req.body);
    const userId = userIdFromTicket(ticket);
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || !totp || !checkTotp(user.twoFactorSecretEncrypted, totp))
      throw unauthorized("The code is not correct", "TOTP_INVALID");
    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, user.id));
    await audit(req, "auth.2fa_enabled", "user", user.id, undefined, user.id);
    await sendSession(req, res, user.id);
  }),
);

// ---------- Google ----------
authRouter.post(
  "/auth/google",
  ah(async (req, res) => {
    const { idToken, timezone } = parse(googleLoginSchema, req.body);
    const g = await verifyGoogleIdToken(idToken);
    let [user] = await db.select().from(users).where(eq(users.googleId, g.sub)).limit(1);
    if (!user) {
      const [byEmail] = await db.select().from(users).where(eq(users.email, g.email)).limit(1);
      if (byEmail) {
        if (needsTwoFactor(byEmail.role as Role))
          throw unauthorized("Staff must log in with email and two-step check", "STAFF_EMAIL_LOGIN_ONLY");
        [user] = await db.update(users).set({ googleId: g.sub }).where(eq(users.id, byEmail.id)).returning();
      } else {
        // Anonymous by default: nickname from the first name only
        user = await createClientUser({
          email: g.email,
          googleId: g.sub,
          nickname: g.name?.split(" ")[0] ?? "Friend",
          timezone,
          consent: true,
        });
      }
    }
    await sendSession(req, res, user!.id);
  }),
);

// ---------- Professional application (FR-21) ----------
authRouter.post(
  "/auth/pro/signup",
  ah(async (req, res) => {
    const input = parse(professionalSignupSchema, req.body);
    const [exists] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (exists) throw conflict("An account with this email already exists. Please log in.", "EMAIL_TAKEN");
    const [phoneTaken] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.phone, input.phone))
      .limit(1);
    if (phoneTaken) throw conflict("This phone number is already used by another account.", "PHONE_TAKEN");
    const user = await createProfessionalUser({ ...input, passwordHash: await hashPassword(input.password) });
    await audit(req, "professional.signup", "user", user.id, undefined, user.id);
    res.status(201);
    await sendSession(req, res, user.id);
  }),
);

// ---------- Refresh and logout ----------
authRouter.post(
  "/auth/refresh",
  ah(async (req, res) => {
    const token =
      (req.cookies?.[REFRESH_COOKIE] as string | undefined) ?? (req.body?.refreshToken as string | undefined);
    if (!token) throw unauthorized("Please log in", "NO_REFRESH");
    try {
      const { accessToken, refreshToken } = await rotateRefreshToken(token, req.headers["user-agent"]);
      setRefreshCookie(res, refreshToken);
      res.json({ accessToken, ...(req.headers["x-client"] === "mobile" ? { refreshToken } : {}) });
    } catch (e) {
      clearRefreshCookie(res);
      throw e;
    }
  }),
);

authRouter.post(
  "/auth/logout",
  ah(async (req, res) => {
    const token =
      (req.cookies?.[REFRESH_COOKIE] as string | undefined) ?? (req.body?.refreshToken as string | undefined);
    if (token) await revokeRefreshToken(token);
    clearRefreshCookie(res);
    res.status(204).end();
  }),
);

authRouter.post(
  "/auth/logout-all",
  requireAuth,
  ah(async (req, res) => {
    await revokeAllForUser(req.user!.id);
    clearRefreshCookie(res);
    await audit(req, "auth.logout_all", "user", req.user!.id);
    res.status(204).end();
  }),
);

// ---------- Password reset ----------
authRouter.post(
  "/auth/password/forgot",
  ah(async (req, res) => {
    const { email } = parse(passwordResetRequestSchema, req.body);
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (user) {
      const token = randomToken(32);
      await db
        .insert(passwordResetTokens)
        .values({ userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) });
      await sendEmail(
        email,
        "Reset your HealConnect password",
        `Hello,\n\nUse this link to set a new password. It works for 30 minutes:\n${config.WEB_URL}/reset-password?token=${token}\n\nIf you did not ask for this, you can ignore this email.\n\nHealConnect`,
      );
    }
    // Same answer whether or not the email exists (no account enumeration)
    res.json({ sent: true });
  }),
);

authRouter.post(
  "/auth/password/reset",
  ah(async (req, res) => {
    const { token, password } = parse(passwordResetSchema, req.body);
    const [row] = await db
      .select()
      .from(passwordResetTokens)
      .where(
        and(
          eq(passwordResetTokens.tokenHash, sha256(token)),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!row) throw badRequest("This link has expired. Please ask for a new one.", "RESET_INVALID");
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, row.userId));
    await db
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(eq(passwordResetTokens.id, row.id));
    await revokeAllForUser(row.userId); // log out everywhere after a reset
    await audit(req, "auth.password_reset", "user", row.userId, undefined, row.userId);
    res.json({ ok: true });
  }),
);
