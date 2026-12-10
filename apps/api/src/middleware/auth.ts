// Role-based access middleware (Prompt 4).
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Role } from "@healconnect/shared";
import { forbidden, unauthorized } from "../lib/errors";
import { type AccessClaims, verifyAccessToken } from "../lib/jwt";

export interface AuthUser {
  id: string;
  role: Role;
  clientId?: string;
  professionalId?: string;
  agentId?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const STAFF_ROLES: Role[] = ["ADMIN", "SUPER_ADMIN"];
export const ADMIN_AND_AGENT: Role[] = ["ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT"];

function readToken(req: Request): string | null {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) return h.slice(7);
  return null;
}

export function claimsToUser(c: AccessClaims): AuthUser {
  return { id: c.sub, role: c.role, clientId: c.cid, professionalId: c.pid, agentId: c.aid };
}

/** Attach req.user if a valid token is present; never fails. */
export const optionalAuth: RequestHandler = (req, _res, next) => {
  const token = readToken(req);
  if (token) {
    try {
      req.user = claimsToUser(verifyAccessToken(token));
    } catch {
      /* ignore: treated as guest */
    }
  }
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  const token = readToken(req);
  if (!token) return next(unauthorized());
  try {
    req.user = claimsToUser(verifyAccessToken(token));
    next();
  } catch {
    next(unauthorized("Your session has expired. Please log in again.", "TOKEN_EXPIRED"));
  }
};

export function requireRole(...roles: Role[]): RequestHandler[] {
  return [
    requireAuth,
    (req: Request, _res: Response, next: NextFunction) => {
      if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
      next();
    },
  ];
}

export const requireClient = requireRole("CLIENT");
export const requireProfessional = requireRole("PROFESSIONAL");
export const requireAdmin = requireRole(...STAFF_ROLES);
export const requireStaff = requireRole(...ADMIN_AND_AGENT);

/** Helpers that throw if the token lacks the profile id. */
export function clientIdOf(req: Request): string {
  if (!req.user?.clientId) throw forbidden("Client account required", "CLIENT_ACCOUNT_REQUIRED");
  return req.user.clientId;
}
export function professionalIdOf(req: Request): string {
  if (!req.user?.professionalId)
    throw forbidden("Professional account required", "PROFESSIONAL_ACCOUNT_REQUIRED");
  return req.user.professionalId;
}
