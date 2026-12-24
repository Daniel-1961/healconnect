// Authentication: OTP, email/password, Google, JWT access + rotating refresh tokens, TOTP 2FA (FR-08, FR-12, FR-16).
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { Response } from "express";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import type { MeDto, Role, UiLocale } from "@healconnect/shared";
import { config, isProd } from "../../config";
import { db } from "../../db";
import {
  clients,
  notificationPreferences,
  organizationStaff,
  organizations,
  otpCodes,
  professionals,
  refreshTokens,
  users,
} from "../../db/schema";
import { decrypt, encrypt, randomToken, sha256 } from "../../lib/crypto";
import { AppError, badRequest, unauthorized } from "../../lib/errors";
import { type AccessClaims, REFRESH_TTL_DAYS, signAccessToken } from "../../lib/jwt";
import { getSmsProvider, SmsError } from "../../providers/sms";

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_MS = 60_000;
/** At most this many codes per phone per hour: limits SMS cost abuse (SMS pumping), Prompt 24. */
export const OTP_MAX_PER_HOUR = 5;
export const REFRESH_COOKIE = "hc_rt";

// ---------- OTP ----------
export async function requestOtp(
  phone: string,
  purpose: "LOGIN" | "SIGNUP",
): Promise<{ resendInSeconds: number }> {
  const [last] = await db
    .select()
    .from(otpCodes)
    .where(eq(otpCodes.phone, phone))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (last && Date.now() - last.createdAt.getTime() < OTP_RESEND_MS) {
    return { resendInSeconds: Math.ceil((OTP_RESEND_MS - (Date.now() - last.createdAt.getTime())) / 1000) };
  }
  const [{ n } = { n: 0 }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(otpCodes)
    .where(and(eq(otpCodes.phone, phone), gt(otpCodes.createdAt, new Date(Date.now() - 3_600_000))));
  if (n >= OTP_MAX_PER_HOUR)
    throw new AppError(429, "OTP_TOO_MANY", "Too many codes for this number. Please try again in an hour.");
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  const [otp] = await db
    .insert(otpCodes)
    .values({
      phone,
      codeHash: sha256(`${phone}:${code}`),
      purpose,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    })
    .returning({ id: otpCodes.id });
  try {
    // Discreet: no mention of mental health (FR-16)
    await getSmsProvider().send(
      phone,
      `Your HealConnect code is ${code}. It expires in 5 minutes. Do not share it.`,
    );
  } catch (err) {
    // Not sent: drop the code so the user can ask again at once (no resend wait for a code they never got)
    await db.delete(otpCodes).where(eq(otpCodes.id, otp!.id));
    if (err instanceof SmsError && err.code === "UNSUPPORTED_NUMBER")
      throw badRequest("We can only send codes to Ethio Telecom numbers (+2519…).", "SMS_UNSUPPORTED_NUMBER");
    throw new AppError(
      503,
      "SMS_UNAVAILABLE",
      "We could not send the code right now. Please try again in a few minutes.",
    );
  }
  return { resendInSeconds: OTP_RESEND_MS / 1000 };
}

export async function verifyOtp(phone: string, code: string): Promise<void> {
  const [otp] = await db
    .select()
    .from(otpCodes)
    .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt), gt(otpCodes.expiresAt, new Date())))
    .orderBy(desc(otpCodes.createdAt))
    .limit(1);
  if (!otp) throw badRequest("The code has expired. Please ask for a new one.", "OTP_EXPIRED");
  if (otp.attempts >= OTP_MAX_ATTEMPTS)
    throw badRequest("Too many tries. Please ask for a new code.", "OTP_LOCKED");
  const ok = crypto.timingSafeEqual(Buffer.from(otp.codeHash), Buffer.from(sha256(`${phone}:${code}`)));
  if (!ok) {
    await db
      .update(otpCodes)
      .set({ attempts: otp.attempts + 1 })
      .where(eq(otpCodes.id, otp.id));
    throw badRequest("The code is not correct", "OTP_INVALID");
  }
  await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, otp.id));
}

// ---------- Users ----------
export async function createClientUser(input: {
  phone?: string;
  email?: string;
  passwordHash?: string;
  googleId?: string;
  nickname: string;
  fullName?: string | null;
  isAnonymous?: boolean;
  language?: UiLocale;
  timezone?: string;
  city?: string | null;
  createdByAgentId?: string;
  consent: boolean;
}) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        role: "CLIENT",
        phone: input.phone,
        email: input.email,
        passwordHash: input.passwordHash,
        googleId: input.googleId,
        language: input.language ?? "en",
      })
      .returning();
    await tx.insert(clients).values({
      userId: user!.id,
      nickname: input.nickname,
      fullName: input.fullName || null,
      // Anonymous by default unless a real name is given and the client opts out (FR-16)
      isAnonymous: input.isAnonymous ?? true,
      city: input.city ?? null,
      timezone: input.timezone ?? "Africa/Addis_Ababa",
      country: input.phone && !input.phone.startsWith("+251") ? "INTL" : "ET",
      consentAt: input.consent ? new Date() : null,
      createdByAgentId: input.createdByAgentId,
    });
    await tx.insert(notificationPreferences).values({ userId: user!.id });
    return user!;
  });
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "professional"
  );
}

export async function createProfessionalUser(input: {
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  language?: string;
}) {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        role: "PROFESSIONAL",
        email: input.email,
        phone: input.phone,
        passwordHash: input.passwordHash,
        language: input.language ?? "en",
      })
      .returning();
    await tx.insert(professionals).values({
      userId: user!.id,
      slug: `${slugify(input.fullName)}-${randomToken(4)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")}`,
      fullName: input.fullName,
      personalPhone: input.phone,
      personalEmail: input.email,
      status: "DRAFT", // stays unlisted until admin approves (FR-21)
    });
    await tx.insert(notificationPreferences).values({ userId: user!.id });
    return user!;
  });
}

export const hashPassword = (p: string) => bcrypt.hash(p, 12);
export const checkPassword = (p: string, hash: string | null) =>
  hash ? bcrypt.compare(p, hash) : Promise.resolve(false);

// ---------- Tokens ----------
async function claimsFor(userId: string): Promise<AccessClaims> {
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    with: {
      client: { columns: { id: true } },
      professional: { columns: { id: true } },
      supportAgent: { columns: { id: true } },
    },
  });
  if (!user || !user.isActive || user.deletedAt)
    throw unauthorized("This account is not active", "ACCOUNT_INACTIVE");
  return {
    sub: user.id,
    role: user.role as Role,
    cid: user.client?.id,
    pid: user.professional?.id,
    aid: user.supportAgent?.id,
  };
}

export async function issueTokens(userId: string, userAgent?: string, family?: string) {
  const claims = await claimsFor(userId);
  const refreshToken = randomToken(48);
  await db.insert(refreshTokens).values({
    userId,
    tokenHash: sha256(refreshToken),
    family: family ?? crypto.randomUUID(),
    userAgent: userAgent?.slice(0, 200),
    expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 86400_000),
  });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  return { accessToken: signAccessToken(claims), refreshToken };
}

/** How long a just-replaced refresh token is still accepted (two tabs refreshing at once, WEB-18). */
export const REFRESH_GRACE_MS = 30_000;

/** Rotation with reuse detection: if an old token is presented again, revoke the whole family. */
export async function rotateRefreshToken(token: string, userAgent?: string) {
  const [row] = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.tokenHash, sha256(token)))
    .limit(1);
  if (!row) throw unauthorized("Please log in again", "REFRESH_INVALID");
  if (
    row.revokedAt &&
    row.expiresAt > new Date() &&
    Date.now() - row.revokedAt.getTime() < REFRESH_GRACE_MS
  ) {
    // WEB-18: replaced moments ago, most likely by another tab of the same browser. If the login is still
    // active (not logged out), give this tab its own token in the same family instead of treating it as theft.
    const [active] = await db
      .select({ id: refreshTokens.id })
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.family, row.family),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (active) return issueTokens(row.userId, userAgent, row.family);
  }
  if (row.revokedAt) {
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.family, row.family), isNull(refreshTokens.revokedAt)));
    throw unauthorized("Please log in again", "REFRESH_REUSED");
  }
  if (row.expiresAt < new Date()) throw unauthorized("Please log in again", "REFRESH_EXPIRED");
  await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, row.id));
  return issueTokens(row.userId, userAgent, row.family);
}

export async function revokeRefreshToken(token: string) {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.tokenHash, sha256(token)));
}

export async function revokeAllForUser(userId: string) {
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
}

export function setRefreshCookie(res: Response, token: string) {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: REFRESH_TTL_DAYS * 86400_000,
  });
}
export function clearRefreshCookie(res: Response) {
  res.clearCookie(REFRESH_COOKIE, { path: "/" });
}

// ---------- 2FA (TOTP) ----------
authenticator.options = { window: 1 };

/** A new TOTP secret, its otpauth link and the link as a QR image (data URL) for apps that scan it. */
export async function newTotpSecret(email: string) {
  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(email, "HealConnect", secret);
  const qr = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 200 });
  return { secret, otpauthUrl, qr };
}
export function checkTotp(encryptedSecret: string | null, token: string): boolean {
  if (!encryptedSecret) return false;
  return authenticator.check(token, decrypt(encryptedSecret));
}
export const encryptTotpSecret = (s: string) => encrypt(s);

// ---------- Google ----------
export async function verifyGoogleIdToken(
  idToken: string,
): Promise<{ sub: string; email: string; name?: string }> {
  if (!config.GOOGLE_CLIENT_ID) throw badRequest("Google sign-in is not set up yet", "GOOGLE_DISABLED");
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!res.ok) throw unauthorized("Google sign-in failed", "GOOGLE_FAILED");
  const data = (await res.json()) as {
    aud?: string;
    sub?: string;
    email?: string;
    email_verified?: string;
    name?: string;
  };
  if (data.aud !== config.GOOGLE_CLIENT_ID || !data.sub || !data.email || data.email_verified !== "true") {
    throw unauthorized("Google sign-in failed", "GOOGLE_FAILED");
  }
  return { sub: data.sub, email: data.email.toLowerCase(), name: data.name };
}

// ---------- Me ----------
export async function getMe(userId: string): Promise<MeDto> {
  const u = await db.query.users.findFirst({
    where: eq(users.id, userId),
    with: { client: true, professional: { columns: { id: true, status: true, fullName: true, slug: true } } },
  });
  if (!u) throw unauthorized();
  const [org] = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      status: organizations.status,
      role: organizationStaff.role,
    })
    .from(organizationStaff)
    .innerJoin(organizations, eq(organizations.id, organizationStaff.organizationId))
    .where(eq(organizationStaff.userId, u.id))
    .limit(1);
  return {
    id: u.id,
    role: u.role as Role,
    email: u.email,
    phone: u.phone,
    language: (u.language as UiLocale) ?? "en",
    twoFactorEnabled: u.twoFactorEnabled,
    client: u.client
      ? {
          id: u.client.id,
          nickname: u.client.nickname,
          fullName: u.client.fullName,
          isAnonymous: u.client.isAnonymous,
          city: u.client.city,
          timezone: u.client.timezone,
          shareRealNameByDefault: u.client.shareRealNameByDefault,
        }
      : null,
    professional: u.professional ?? null,
    organization: org ?? null,
  };
}

/** Staff log in with email and mandatory two-step check. Facility admins see bookings, so they count as staff. */
export const isStaffRole = (r: Role) =>
  r === "ADMIN" || r === "SUPER_ADMIN" || r === "SUPPORT_AGENT" || r === "FACILITY_ADMIN" || r === "SPONSOR";

/**
 * Accounts that must use two-step login and may only log in with email: staff, and organization managers
 * (they handle an organization's bookings and money). Managers use the website, not the admin console.
 */
export const needsTwoFactor = (r: Role) => isStaffRole(r) || r === "ORG_MANAGER";
