// Organizations, stage O2: the people. The owner (a professional) and managers (ORG_MANAGER accounts) run the
// organization from the website's /org area. The owner invites managers by email; managers must set up
// two-step login before they get in. Owner and managers invite approved professionals as members; a
// professional is listed only after accepting, and can leave at any time.
import {
  orgInviteAcceptSchema,
  orgManagerInviteSchema,
  orgMemberInviteSchema,
  type OrgAreaDto,
  type OrgInviteInfoDto,
  type OrgManagersDto,
  type OrgMemberDto,
  type OrgStaffRole,
  type ProOrgMembershipDto,
} from "@healconnect/shared";
import { and, asc, count, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { Router, type NextFunction, type Request, type Response } from "express";
import { config } from "../../config";
import { db } from "../../db";
import {
  bookings,
  organizationManagerInvites,
  organizationMembers,
  organizationShifts,
  organizationStaff,
  organizations,
  professionals,
  refreshTokens,
  users,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { randomToken, sha256 } from "../../lib/crypto";
import { badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import { signTwoFactorTicket } from "../../lib/jwt";
import { ah, parse } from "../../lib/validate";
import { professionalIdOf, requireProfessional, requireRole } from "../../middleware/auth";
import { sendEmail } from "../../providers/email";
import { hashPassword } from "../auth/auth.service";
import { notify, render, type NotifyEvent } from "../notifications/notify";
import { memberLimitOf, subscriptionSummary } from "./subscriptions.service";

export const orgPeopleRouter = Router();

type Org = typeof organizations.$inferSelect;
const INVITE_DAYS = 7;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

export interface OrgContext {
  org: Org;
  role: OrgStaffRole;
}

/** Owner or manager of an organization. Attaches the organization to res.locals.orgCtx. */
export const requireOrgStaff = [
  ...requireRole("PROFESSIONAL", "ORG_MANAGER"),
  ah(async (req: Request, res: Response, next: NextFunction) => {
    const [row] = await db
      .select({ org: organizations, role: organizationStaff.role })
      .from(organizationStaff)
      .innerJoin(organizations, eq(organizations.id, organizationStaff.organizationId))
      .where(eq(organizationStaff.userId, req.user!.id))
      .limit(1);
    if (!row) throw notFound("You do not run an organization", "ORG_NOT_FOUND");
    res.locals.orgCtx = { org: row.org, role: row.role } satisfies OrgContext;
    next();
  }),
];
export const ctx = (res: Response) => res.locals.orgCtx as OrgContext;

/** People can be invited only once the organization is approved (and not while it is paused). */
function requireApproved(org: Org) {
  if (org.status !== "APPROVED")
    throw conflict("The organization must be approved first", "ORG_NOT_APPROVED");
}
export function requireOwner(c: OrgContext) {
  if (c.role !== "OWNER") throw forbidden("Only the owner can do this", "ORG_OWNER_ONLY");
}

/** Owner and managers: the people told about members joining, declining or leaving. */
async function staffUserIds(organizationId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: organizationStaff.userId })
    .from(organizationStaff)
    .where(eq(organizationStaff.organizationId, organizationId));
  return rows.map((r) => r.userId);
}
async function notifyStaff(organizationId: string, event: NotifyEvent, name: string, exceptUserId?: string) {
  for (const id of await staffUserIds(organizationId))
    if (id !== exceptUserId) await notify(id, event, { name }, "/org/members");
}

// ---------- The /org area ----------

orgPeopleRouter.get(
  "/org",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const { org, role } = ctx(res);
    const [members, managers, invites, me] = await Promise.all([
      db
        .select({ status: organizationMembers.status, n: count() })
        .from(organizationMembers)
        .where(
          and(
            eq(organizationMembers.organizationId, org.id),
            inArray(organizationMembers.status, ["ACTIVE", "INVITED"]),
          ),
        )
        .groupBy(organizationMembers.status),
      db
        .select({ n: count() })
        .from(organizationStaff)
        .where(and(eq(organizationStaff.organizationId, org.id), eq(organizationStaff.role, "MANAGER"))),
      db.select({ n: count() }).from(organizationManagerInvites).where(openInvite(org.id)),
      db.select({ twoFactorEnabled: users.twoFactorEnabled }).from(users).where(eq(users.id, req.user!.id)),
    ]);
    const dto: OrgAreaDto = {
      organization: {
        id: org.id,
        slug: org.slug,
        name: org.name,
        status: org.status,
        isLive: org.isLive,
        reviewNote: org.status === "APPROVED" ? null : org.rejectionReason,
      },
      role,
      twoFactorEnabled: me[0]?.twoFactorEnabled ?? false,
      counts: {
        activeMembers: members.find((m) => m.status === "ACTIVE")?.n ?? 0,
        invitedMembers: members.find((m) => m.status === "INVITED")?.n ?? 0,
        managers: managers[0]?.n ?? 0,
        openManagerInvites: invites[0]?.n ?? 0,
      },
      subscription: await subscriptionSummary(org),
    };
    res.json(dto);
  }),
);

// ---------- Members (approved professionals) ----------

async function checkMemberLimit(org: Org, statuses: ("ACTIVE" | "INVITED")[]) {
  const limit = await memberLimitOf(org);
  if (limit === null) return;
  const [n] = await db
    .select({ n: count() })
    .from(organizationMembers)
    .where(
      and(eq(organizationMembers.organizationId, org.id), inArray(organizationMembers.status, statuses)),
    );
  if ((n?.n ?? 0) >= limit)
    throw conflict(`Your plan allows ${limit} members`, "PLAN_MEMBER_LIMIT", { limit });
}

async function memberRows(organizationId: string, ownerProfessionalId: string): Promise<OrgMemberDto[]> {
  const rows = await db
    .select({ m: organizationMembers, p: professionals })
    .from(organizationMembers)
    .innerJoin(professionals, eq(professionals.id, organizationMembers.professionalId))
    .where(eq(organizationMembers.organizationId, organizationId))
    .orderBy(asc(professionals.fullName));
  return rows.map(({ m, p }) => ({
    id: m.id,
    professionalId: p.id,
    fullName: p.fullName,
    title: p.title,
    slug: p.slug,
    type: p.type,
    photoUrl: p.photoUrl,
    status: m.status,
    isOwner: p.id === ownerProfessionalId,
    invitedAt: m.invitedAt.toISOString(),
    respondedAt: iso(m.respondedAt),
    endedAt: iso(m.endedAt),
  }));
}

orgPeopleRouter.get(
  "/org/members",
  ...requireOrgStaff,
  ah(async (_req, res) => {
    const { org } = ctx(res);
    res.json(await memberRows(org.id, org.ownerProfessionalId));
  }),
);

/** The professional named by a login email or a profile link (…/professionals/<slug>, or just the slug). */
async function findProfessional(who: string) {
  const w = who.trim();
  if (w.includes("@") && !w.includes("/")) {
    const [r] = await db
      .select({ p: professionals })
      .from(users)
      .innerJoin(professionals, eq(professionals.userId, users.id))
      .where(and(eq(users.email, w.toLowerCase()), isNull(users.deletedAt)));
    return r?.p;
  }
  const slug = (w.match(/\/professionals\/([^/?#\s]+)/)?.[1] ?? w).toLowerCase();
  const [p] = await db.select().from(professionals).where(eq(professionals.slug, slug));
  return p;
}

orgPeopleRouter.post(
  "/org/members",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireApproved(c.org);
    const { who } = parse(orgMemberInviteSchema, req.body);
    const p = await findProfessional(who);
    if (!p) throw notFound("No professional found with that email or profile link", "PRO_NOT_FOUND");
    if (p.status !== "APPROVED")
      throw conflict("Only approved professionals can join an organization", "PRO_NOT_APPROVED");
    // The owner adding themselves needs no invitation
    const self = p.id === c.org.ownerProfessionalId;
    const now = new Date();
    const values = {
      status: self ? ("ACTIVE" as const) : ("INVITED" as const),
      invitedByUserId: req.user!.id,
      invitedAt: now,
      respondedAt: self ? now : null,
      endedAt: null,
    };
    const [existing] = await db
      .select()
      .from(organizationMembers)
      .where(
        and(eq(organizationMembers.organizationId, c.org.id), eq(organizationMembers.professionalId, p.id)),
      );
    if (existing && (existing.status === "ACTIVE" || existing.status === "INVITED"))
      throw conflict(
        existing.status === "ACTIVE" ? "Already a member" : "Already invited",
        existing.status === "ACTIVE" ? "ALREADY_MEMBER" : "ALREADY_INVITED",
      );
    // The plan may limit members; open invitations count, so the limit cannot be passed by accepting later
    await checkMemberLimit(c.org, ["ACTIVE", "INVITED"]);
    const [row] = existing
      ? await db
          .update(organizationMembers)
          .set(values)
          .where(eq(organizationMembers.id, existing.id))
          .returning()
      : await db
          .insert(organizationMembers)
          .values({ organizationId: c.org.id, professionalId: p.id, ...values })
          .returning();
    await audit(req, "org.member_invite", "organization", c.org.id, { professionalId: p.id, self });
    if (!self) await notify(p.userId, "org_member_invited", { name: c.org.name }, "/pro/organization");
    const [dto] = (await memberRows(c.org.id, c.org.ownerProfessionalId)).filter((m) => m.id === row!.id);
    res.status(201).json(dto);
  }),
);

/**
 * Cancel an invitation, or remove an active member. A member with upcoming organization sessions cannot be
 * removed until those sessions are given to other members (stage O7).
 */
orgPeopleRouter.delete(
  "/org/members/:id",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    const [m] = await db
      .select({ m: organizationMembers, userId: professionals.userId })
      .from(organizationMembers)
      .innerJoin(professionals, eq(professionals.id, organizationMembers.professionalId))
      .where(
        and(eq(organizationMembers.id, req.params.id!), eq(organizationMembers.organizationId, c.org.id)),
      );
    if (!m || (m.m.status !== "ACTIVE" && m.m.status !== "INVITED")) throw notFound();
    if (m.m.status === "INVITED") {
      await db.delete(organizationMembers).where(eq(organizationMembers.id, m.m.id));
      await audit(req, "org.member_invite_cancel", "organization", c.org.id, {
        professionalId: m.m.professionalId,
      });
    } else {
      await assertNoUpcomingSessions(c.org.id, m.m.professionalId);
      await db
        .update(organizationMembers)
        .set({ status: "REMOVED", endedAt: new Date() })
        .where(eq(organizationMembers.id, m.m.id));
      await dropShifts(c.org.id, m.m.professionalId);
      await audit(req, "org.member_remove", "organization", c.org.id, { professionalId: m.m.professionalId });
      if (m.m.professionalId !== c.org.ownerProfessionalId)
        await notify(m.userId, "org_member_removed", { name: c.org.name }, "/pro/organization");
    }
    res.status(204).end();
  }),
);

// ---------- Managers (owner only changes them) ----------

const openInvite = (organizationId: string) =>
  and(
    eq(organizationManagerInvites.organizationId, organizationId),
    isNull(organizationManagerInvites.acceptedAt),
    isNull(organizationManagerInvites.revokedAt),
  );

async function managersDto(org: Org): Promise<OrgManagersDto> {
  const [staff, owner, invites] = await Promise.all([
    db
      .select({ s: organizationStaff, email: users.email, twoFactorEnabled: users.twoFactorEnabled })
      .from(organizationStaff)
      .innerJoin(users, eq(users.id, organizationStaff.userId))
      .where(eq(organizationStaff.organizationId, org.id))
      .orderBy(asc(organizationStaff.createdAt)),
    db
      .select({ fullName: professionals.fullName })
      .from(professionals)
      .where(eq(professionals.id, org.ownerProfessionalId)),
    db
      .select()
      .from(organizationManagerInvites)
      .where(openInvite(org.id))
      .orderBy(desc(organizationManagerInvites.createdAt)),
  ]);
  const now = Date.now();
  return {
    staff: staff.map(({ s, email, twoFactorEnabled }) => ({
      userId: s.userId,
      name: s.role === "OWNER" ? (owner[0]?.fullName ?? "") : (s.name ?? email ?? ""),
      email,
      role: s.role,
      twoFactorEnabled,
      since: s.createdAt.toISOString(),
    })),
    invites: invites.map((i) => ({
      id: i.id,
      name: i.name,
      email: i.email,
      expiresAt: i.expiresAt.toISOString(),
      expired: i.expiresAt.getTime() <= now,
      createdAt: i.createdAt.toISOString(),
    })),
  };
}

orgPeopleRouter.get(
  "/org/managers",
  ...requireOrgStaff,
  ah(async (_req, res) => {
    res.json(await managersDto(ctx(res).org));
  }),
);

/** Invite a manager by email. A new invitation to the same email replaces the old one (and its link). */
orgPeopleRouter.post(
  "/org/managers/invites",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    requireApproved(c.org);
    const input = parse(orgManagerInviteSchema, req.body);
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (taken)
      throw conflict(
        "This email already has a HealConnect account. Managers need a new account; use another email.",
        "EMAIL_TAKEN",
      );
    const token = randomToken(32);
    await db.transaction(async (tx) => {
      await tx
        .update(organizationManagerInvites)
        .set({ revokedAt: new Date() })
        .where(and(openInvite(c.org.id), eq(organizationManagerInvites.email, input.email)));
      await tx.insert(organizationManagerInvites).values({
        organizationId: c.org.id,
        email: input.email,
        name: input.name,
        tokenHash: sha256(token),
        invitedByUserId: req.user!.id,
        expiresAt: new Date(Date.now() + INVITE_DAYS * 86400_000),
      });
    });
    // The invitee has no account yet: write in the inviter's language
    const [inviter] = await db
      .select({ language: users.language })
      .from(users)
      .where(eq(users.id, req.user!.id));
    const link = `${config.WEB_URL}/org/join?token=${encodeURIComponent(token)}`;
    const { title, body } = render("org_manager_invite", inviter?.language ?? "en", {
      name: c.org.name,
      person: input.name,
      days: String(INVITE_DAYS),
    });
    await sendEmail(input.email, title, `${body}\n\n${link}`);
    await audit(req, "org.manager_invite", "organization", c.org.id, { email: input.email });
    res.status(201).json(await managersDto(c.org));
  }),
);

orgPeopleRouter.delete(
  "/org/managers/invites/:id",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const [i] = await db
      .update(organizationManagerInvites)
      .set({ revokedAt: new Date() })
      .where(and(openInvite(c.org.id), eq(organizationManagerInvites.id, req.params.id!)))
      .returning({ id: organizationManagerInvites.id });
    if (!i) throw notFound();
    await audit(req, "org.manager_invite_cancel", "organization", c.org.id, { inviteId: i.id });
    res.status(204).end();
  }),
);

/** Remove a manager. Their account exists only for this organization, so it is closed and signed out. */
orgPeopleRouter.delete(
  "/org/managers/:userId",
  ...requireOrgStaff,
  ah(async (req, res) => {
    const c = ctx(res);
    requireOwner(c);
    const [s] = await db
      .select()
      .from(organizationStaff)
      .where(
        and(
          eq(organizationStaff.organizationId, c.org.id),
          eq(organizationStaff.userId, req.params.userId!),
          eq(organizationStaff.role, "MANAGER"),
        ),
      );
    if (!s) throw notFound();
    await db.transaction(async (tx) => {
      await tx
        .delete(organizationStaff)
        .where(and(eq(organizationStaff.organizationId, c.org.id), eq(organizationStaff.userId, s.userId)));
      await tx.update(users).set({ isActive: false }).where(eq(users.id, s.userId));
      await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.userId, s.userId), isNull(refreshTokens.revokedAt)));
    });
    await audit(req, "org.manager_remove", "organization", c.org.id, { userId: s.userId });
    res.status(204).end();
  }),
);

// ---------- Invitation link for managers (public: the invitee has no account yet) ----------

async function inviteByToken(token: string) {
  const [i] = await db
    .select({ i: organizationManagerInvites, org: organizations })
    .from(organizationManagerInvites)
    .innerJoin(organizations, eq(organizations.id, organizationManagerInvites.organizationId))
    .where(
      and(
        eq(organizationManagerInvites.tokenHash, sha256(token)),
        isNull(organizationManagerInvites.acceptedAt),
        isNull(organizationManagerInvites.revokedAt),
        gt(organizationManagerInvites.expiresAt, new Date()),
      ),
    );
  if (!i || i.org.status !== "APPROVED")
    throw notFound("This invitation link is not valid any more. Ask for a new one.", "INVITE_INVALID");
  return i;
}

orgPeopleRouter.get(
  "/org-invites/:token",
  ah(async (req, res) => {
    const { i, org } = await inviteByToken(req.params.token!);
    const dto: OrgInviteInfoDto = { organizationName: org.name, name: i.name, email: i.email };
    res.json(dto);
  }),
);

/**
 * Create the manager account. The answer is the same as a first staff login: set up two-step login with the
 * ticket (/auth/2fa/setup, then /auth/2fa/enable), which signs them in.
 */
orgPeopleRouter.post(
  "/org-invites/:token/accept",
  ah(async (req, res) => {
    const input = parse(orgInviteAcceptSchema, req.body);
    const { i, org } = await inviteByToken(req.params.token!);
    const [taken] = await db.select({ id: users.id }).from(users).where(eq(users.email, i.email));
    if (taken) throw conflict("This email already has an account", "EMAIL_TAKEN");
    const passwordHash = await hashPassword(input.password);
    const userId = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ role: "ORG_MANAGER", email: i.email, passwordHash, language: input.language ?? "en" })
        .returning({ id: users.id });
      await tx
        .insert(organizationStaff)
        .values({ organizationId: org.id, userId: u!.id, role: "MANAGER", name: input.name });
      await tx
        .update(organizationManagerInvites)
        .set({ acceptedAt: new Date() })
        .where(eq(organizationManagerInvites.id, i.id));
      return u!.id;
    });
    await audit(req, "org.manager_join", "organization", org.id, { userId }, userId);
    for (const id of await staffUserIds(org.id))
      if (id !== userId) await notify(id, "org_manager_joined", { name: input.name }, "/org/managers");
    res.status(201).json({ twoFactorSetupRequired: true, ticket: signTwoFactorTicket(userId) });
  }),
);

// ---------- A professional's own memberships ----------

/**
 * Stage O7: a member cannot leave or be removed while the organization still has them on upcoming sessions
 * (held or confirmed). The owner or a manager gives those sessions to other members first. Past clients stay
 * the organization's clients, and the member keeps their own session notes.
 */
async function assertNoUpcomingSessions(organizationId: string, professionalId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(bookings)
    .where(
      and(
        eq(bookings.organizationId, organizationId),
        eq(bookings.professionalId, professionalId),
        inArray(bookings.status, ["HELD", "CONFIRMED"]),
        gt(bookings.endsAt, new Date()),
      ),
    );
  const n = row?.n ?? 0;
  if (n > 0)
    throw conflict("This member still has upcoming sessions for the organization", "MEMBER_HAS_SESSIONS", {
      sessions: n,
    });
}

/** A member who leaves or is removed has no shifts any more. */
async function dropShifts(organizationId: string, professionalId: string) {
  await db
    .delete(organizationShifts)
    .where(
      and(
        eq(organizationShifts.organizationId, organizationId),
        eq(organizationShifts.professionalId, professionalId),
      ),
    );
}

async function myMemberships(professionalId: string): Promise<ProOrgMembershipDto[]> {
  const rows = await db
    .select({ m: organizationMembers, org: organizations })
    .from(organizationMembers)
    .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
    .where(
      and(
        eq(organizationMembers.professionalId, professionalId),
        inArray(organizationMembers.status, ["INVITED", "ACTIVE"]),
        // Invitations from an organization that is no longer approved are not shown
        ne(organizations.status, "REJECTED"),
      ),
    )
    .orderBy(desc(organizationMembers.invitedAt));
  const shifts = await db
    .select()
    .from(organizationShifts)
    .where(eq(organizationShifts.professionalId, professionalId))
    .orderBy(asc(organizationShifts.weekday), asc(organizationShifts.startTime));
  return rows.map(({ m, org }) => ({
    id: m.id,
    status: m.status,
    invitedAt: m.invitedAt.toISOString(),
    respondedAt: iso(m.respondedAt),
    organization: {
      id: org.id,
      slug: org.slug,
      name: org.name,
      description: org.description,
      languages: org.languages,
    },
    shifts: shifts
      .filter((s) => s.organizationId === org.id)
      .map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime })),
  }));
}

orgPeopleRouter.get(
  "/pro/organizations",
  ...requireProfessional,
  ah(async (req, res) => {
    res.json(await myMemberships(professionalIdOf(req)));
  }),
);

orgPeopleRouter.post(
  "/pro/organizations/:id/:action(accept|decline|leave)",
  ...requireProfessional,
  ah(async (req, res) => {
    const pid = professionalIdOf(req);
    const action = req.params.action as "accept" | "decline" | "leave";
    const [row] = await db
      .select({ m: organizationMembers, org: organizations, pro: professionals })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizations.id, organizationMembers.organizationId))
      .innerJoin(professionals, eq(professionals.id, organizationMembers.professionalId))
      .where(and(eq(organizationMembers.id, req.params.id!), eq(organizationMembers.professionalId, pid)));
    if (!row) throw notFound();
    const { m, org, pro } = row;
    const needed = action === "leave" ? "ACTIVE" : "INVITED";
    if (m.status !== needed) throw conflict("This invitation is not open any more", "INVALID_STATUS");
    if (action === "accept" && org.status !== "APPROVED")
      throw conflict("This organization cannot take members right now", "ORG_NOT_APPROVED");
    if (action === "accept" && pro.status !== "APPROVED")
      throw badRequest("Your profile must be approved first", "PRO_NOT_APPROVED");
    if (action === "accept") await checkMemberLimit(org, ["ACTIVE"]);
    if (action === "leave") await assertNoUpcomingSessions(org.id, pid);
    const now = new Date();
    const set =
      action === "accept"
        ? { status: "ACTIVE" as const, respondedAt: now }
        : action === "decline"
          ? { status: "DECLINED" as const, respondedAt: now }
          : { status: "LEFT" as const, endedAt: now };
    await db.update(organizationMembers).set(set).where(eq(organizationMembers.id, m.id));
    if (action === "leave") await dropShifts(org.id, pid);
    await audit(req, `org.member_${action}`, "organization", org.id, { professionalId: pid });
    const event: NotifyEvent =
      action === "accept"
        ? "org_member_joined"
        : action === "decline"
          ? "org_member_declined"
          : "org_member_left";
    await notifyStaff(org.id, event, pro.fullName, req.user!.id);
    res.json(await myMemberships(pid));
  }),
);
