import jwt from "jsonwebtoken";
import type { Role } from "@healconnect/shared";
import { config } from "../config";

export interface AccessClaims {
  sub: string; // user id
  role: Role;
  cid?: string; // client id
  pid?: string; // professional id
  aid?: string; // support agent id
}

export const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes (Prompt 4)
export const REFRESH_TTL_DAYS = 30;

export function signAccessToken(claims: AccessClaims): string {
  return jwt.sign(claims, config.JWT_ACCESS_SECRET, { expiresIn: ACCESS_TTL_SECONDS, issuer: "healconnect" });
}

export function verifyAccessToken(token: string): AccessClaims {
  return jwt.verify(token, config.JWT_ACCESS_SECRET, { issuer: "healconnect" }) as AccessClaims;
}

/** Short-lived token for the 2-step admin login (password ok, waiting for TOTP). */
export function signTwoFactorTicket(userId: string): string {
  return jwt.sign({ sub: userId, kind: "2fa" }, config.JWT_ACCESS_SECRET, { expiresIn: 300, issuer: "healconnect" });
}
