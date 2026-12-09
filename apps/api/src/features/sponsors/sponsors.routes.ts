// Sponsored and reduced-fee sessions, discount codes (Prompt 20).
// Clients apply to programs; admins or the sponsor approve. Sponsor reports never show client names or ids.
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { type RequestHandler, Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  bookings,
  clients,
  consultationFees,
  discountCodes,
  professionals,
  sponsorLedger,
  sponsorProgramProfessionals,
  sponsorPrograms,
  sponsors,
  sponsorshipApplications,
  users,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { decryptText, encryptText } from "../../lib/crypto";
import { badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { clientIdOf, requireAdmin, requireClient, requireRole } from "../../middleware/auth";
import { hashPassword } from "../auth/auth.service";
import { notify } from "../notifications/notify";
import { discountFor, findUsableCode, normalizeCode } from "./funding";

export const sponsorsRouter = Router();

// ---------- Public and client ----------
sponsorsRouter.get(
  "/sponsored-programs",
  ah(async (_req, res) => {
    const rows = await db
      .select({
        id: sponsorPrograms.id,
        name: sponsorPrograms.name,
        description: sponsorPrograms.description,
        eligibility: sponsorPrograms.eligibility,
        maxSessionsPerClient: sponsorPrograms.maxSessionsPerClient,
        subsidyPercent: sponsorPrograms.subsidyPercent,
        sponsor: sponsors.name,
      })
      .from(sponsorPrograms)
      .innerJoin(sponsors, eq(sponsors.id, sponsorPrograms.sponsorId))
      .where(and(eq(sponsorPrograms.isActive, true), eq(sponsors.isActive, true)))
      .orderBy(asc(sponsorPrograms.name));
    res.json(rows);
  }),
);

sponsorsRouter.post(
  "/sponsored-programs/:id/apply",
  ...requireClient,
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(10).max(1000) }), req.body);
    const [p] = await db
      .select()
      .from(sponsorPrograms)
      .where(and(eq(sponsorPrograms.id, req.params.id!), eq(sponsorPrograms.isActive, true)));
    if (!p) throw notFound("This program is not open", "PROGRAM_NOT_OPEN");
    const [exists] = await db
      .select({ id: sponsorshipApplications.id })
      .from(sponsorshipApplications)
      .where(
        and(
          eq(sponsorshipApplications.programId, p.id),
          eq(sponsorshipApplications.clientId, clientIdOf(req)),
        ),
      );
    if (exists) throw conflict("You already applied to this program", "ALREADY_APPLIED");
    const [a] = await db
      .insert(sponsorshipApplications)
      .values({ programId: p.id, clientId: clientIdOf(req), reason: encryptText(reason)! }) // may hold health details
      .returning();
    res.status(201).json({ id: a!.id, status: a!.status });
  }),
);

/** My applications, with what is left and which professionals take part. */
sponsorsRouter.get(
  "/me/sponsorships",
  ...requireClient,
  ah(async (req, res) => {
    const rows = await db
      .select({ app: sponsorshipApplications, program: sponsorPrograms, sponsor: sponsors.name })
      .from(sponsorshipApplications)
      .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
      .innerJoin(sponsors, eq(sponsors.id, sponsorPrograms.sponsorId))
      .where(eq(sponsorshipApplications.clientId, clientIdOf(req)))
      .orderBy(desc(sponsorshipApplications.createdAt));
    const programIds = rows.map((r) => r.program.id);
    const pros = programIds.length
      ? await db
          .select()
          .from(sponsorProgramProfessionals)
          .where(inArray(sponsorProgramProfessionals.programId, programIds))
      : [];
    res.json(
      rows.map((r) => ({
        id: r.app.id,
        status: r.app.status,
        programId: r.program.id,
        programName: r.program.name,
        sponsor: r.sponsor,
        subsidyPercent: r.program.subsidyPercent,
        sessionsUsed: r.app.sessionsUsed,
        maxSessions: r.program.maxSessionsPerClient,
        active: r.program.isActive,
        professionalIds: pros.filter((p) => p.programId === r.program.id).map((p) => p.professionalId),
      })),
    );
  }),
);

/** Preview a discount code for a fee. The real check happens again when booking. */
sponsorsRouter.post(
  "/discount-codes/check",
  ...requireClient,
  ah(async (req, res) => {
    const input = parse(
      z.object({
        code: z.string().trim().min(3).max(40),
        professionalId: z.string().uuid(),
        sessionType: z.string(),
        durationMinutes: z.number().int(),
        currency: z.enum(["ETB", "USD"]),
      }),
      req.body,
    );
    const d = await findUsableCode(input.code);
    const [fee] = await db
      .select()
      .from(consultationFees)
      .where(
        and(
          eq(consultationFees.professionalId, input.professionalId),
          eq(
            consultationFees.sessionType,
            input.sessionType as (typeof consultationFees.sessionType.enumValues)[number],
          ),
          eq(consultationFees.durationMinutes, input.durationMinutes),
        ),
      );
    if (!fee) throw badRequest("This professional does not offer this session type and length", "NO_FEE");
    const price = input.currency === "USD" ? fee.priceUsd : fee.priceEtb;
    const discount = discountFor(d, price, input.currency);
    res.json({ code: d.code, discount, price: price - discount });
  }),
);

// ---------- Platform admin ----------
const sponsorInput = z.object({
  name: z.string().trim().min(2).max(120),
  kind: z.enum(["NGO", "COMPANY", "DONOR"]),
  contactEmail: z.string().email(),
});
const programInput = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  eligibility: z.string().trim().max(1000).nullable().optional(),
  maxSessionsPerClient: z.number().int().min(1).max(52),
  subsidyPercent: z.number().int().min(1).max(100),
});

sponsorsRouter.get(
  "/admin/sponsors",
  ...requireAdmin,
  ah(async (_req, res) => {
    const list = await db.select().from(sponsors).orderBy(asc(sponsors.name));
    const programs = await db.select().from(sponsorPrograms).orderBy(asc(sponsorPrograms.name));
    const links = await db.select().from(sponsorProgramProfessionals);
    res.json(
      list.map((s) => ({
        ...s,
        programs: programs
          .filter((p) => p.sponsorId === s.id)
          .map((p) => ({
            ...p,
            professionalIds: links.filter((l) => l.programId === p.id).map((l) => l.professionalId),
          })),
      })),
    );
  }),
);

sponsorsRouter.post(
  "/admin/sponsors",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(sponsorInput, req.body);
    const [s] = await db.insert(sponsors).values(input).returning();
    await audit(req, "sponsor.create", "sponsor", s!.id);
    res.status(201).json(s);
  }),
);

sponsorsRouter.patch(
  "/admin/sponsors/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(sponsorInput.partial().extend({ isActive: z.boolean().optional() }), req.body);
    const [s] = await db.update(sponsors).set(input).where(eq(sponsors.id, req.params.id!)).returning();
    if (!s) throw notFound();
    await audit(req, "sponsor.update", "sponsor", s.id, input);
    res.json(s);
  }),
);

/** Add money a sponsor has paid in (bank transfer confirmed by finance). Recorded in the ledger. */
sponsorsRouter.post(
  "/admin/sponsors/:id/top-up",
  ...requireAdmin,
  ah(async (req, res) => {
    const { amountEtb, note } = parse(
      z.object({
        amountEtb: z.number().int().min(1).max(100_000_000),
        note: z.string().trim().min(3).max(300),
      }),
      req.body,
    );
    const balance = await db.transaction(async (tx) => {
      const [s] = await tx
        .update(sponsors)
        .set({ balanceEtb: sql`${sponsors.balanceEtb} + ${amountEtb}` })
        .where(eq(sponsors.id, req.params.id!))
        .returning({ balance: sponsors.balanceEtb });
      if (!s) throw notFound();
      await tx
        .insert(sponsorLedger)
        .values({ sponsorId: req.params.id!, amountEtb, kind: "TOP_UP", note, createdBy: req.user!.id });
      return s.balance;
    });
    await audit(req, "sponsor.top_up", "sponsor", req.params.id!, { amountEtb });
    res.json({ balanceEtb: balance });
  }),
);

/** A login for the sponsor's staff. They set up two-step login at first login. */
sponsorsRouter.post(
  "/admin/sponsors/:id/user",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(
      z.object({ email: z.string().email().toLowerCase(), tempPassword: z.string().min(10).max(100) }),
      req.body,
    );
    const [s] = await db.select().from(sponsors).where(eq(sponsors.id, req.params.id!));
    if (!s) throw notFound();
    if (s.userId) throw conflict("This sponsor already has a login", "SPONSOR_HAS_LOGIN");
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (exists) throw conflict("This email already has an account", "EMAIL_TAKEN");
    const userId = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ role: "SPONSOR", email: input.email, passwordHash: await hashPassword(input.tempPassword) })
        .returning({ id: users.id });
      await tx.update(sponsors).set({ userId: u!.id }).where(eq(sponsors.id, s.id));
      return u!.id;
    });
    await audit(req, "sponsor.user_create", "user", userId);
    res.status(201).json({ userId });
  }),
);

sponsorsRouter.post(
  "/admin/sponsors/:id/programs",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(programInput, req.body);
    const [s] = await db.select({ id: sponsors.id }).from(sponsors).where(eq(sponsors.id, req.params.id!));
    if (!s) throw notFound();
    const [p] = await db
      .insert(sponsorPrograms)
      .values({ ...input, sponsorId: s.id })
      .returning();
    await audit(req, "program.create", "sponsor_program", p!.id);
    res.status(201).json(p);
  }),
);

sponsorsRouter.patch(
  "/admin/programs/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(programInput.partial().extend({ isActive: z.boolean().optional() }), req.body);
    const [p] = await db
      .update(sponsorPrograms)
      .set(input)
      .where(eq(sponsorPrograms.id, req.params.id!))
      .returning();
    if (!p) throw notFound();
    await audit(req, "program.update", "sponsor_program", p.id, input);
    res.json(p);
  }),
);

/** Which professionals take part (approved professionals only). */
sponsorsRouter.put(
  "/admin/programs/:id/professionals",
  ...requireAdmin,
  ah(async (req, res) => {
    const { professionalIds } = parse(
      z.object({ professionalIds: z.array(z.string().uuid()).max(500) }),
      req.body,
    );
    const [p] = await db
      .select({ id: sponsorPrograms.id })
      .from(sponsorPrograms)
      .where(eq(sponsorPrograms.id, req.params.id!));
    if (!p) throw notFound();
    const ok = professionalIds.length
      ? await db
          .select({ id: professionals.id })
          .from(professionals)
          .where(and(inArray(professionals.id, professionalIds), eq(professionals.status, "APPROVED")))
      : [];
    await db.transaction(async (tx) => {
      await tx.delete(sponsorProgramProfessionals).where(eq(sponsorProgramProfessionals.programId, p.id));
      if (ok.length)
        await tx
          .insert(sponsorProgramProfessionals)
          .values(ok.map((o) => ({ programId: p.id, professionalId: o.id })));
    });
    await audit(req, "program.professionals", "sponsor_program", p.id, { count: ok.length });
    res.json({ count: ok.length });
  }),
);

// ---------- Applications: admin sees all, a sponsor sees only their programs ----------
const requireAdminOrSponsor: RequestHandler[] = requireRole("ADMIN", "SUPER_ADMIN", "SPONSOR");

async function sponsorIdFor(userId: string) {
  const [s] = await db.select({ id: sponsors.id }).from(sponsors).where(eq(sponsors.userId, userId));
  if (!s) throw forbidden("No sponsor linked to this account", "NO_SPONSOR_LINKED");
  return s.id;
}

sponsorsRouter.get(
  "/sponsorship-applications",
  ...requireAdminOrSponsor,
  ah(async (req, res) => {
    const { status } = parse(
      z.object({ status: z.enum(["PENDING", "APPROVED", "REJECTED"]).default("PENDING") }),
      req.query,
    );
    const sponsorId = req.user!.role === "SPONSOR" ? await sponsorIdFor(req.user!.id) : null;
    const rows = await db
      .select({
        id: sponsorshipApplications.id,
        reason: sponsorshipApplications.reason,
        status: sponsorshipApplications.status,
        sessionsUsed: sponsorshipApplications.sessionsUsed,
        createdAt: sponsorshipApplications.createdAt,
        programId: sponsorPrograms.id,
        programName: sponsorPrograms.name,
        sponsor: sponsors.name,
      })
      .from(sponsorshipApplications)
      .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
      .innerJoin(sponsors, eq(sponsors.id, sponsorPrograms.sponsorId))
      .where(
        and(eq(sponsorshipApplications.status, status), sponsorId ? eq(sponsors.id, sponsorId) : undefined),
      )
      .orderBy(asc(sponsorshipApplications.createdAt))
      .limit(300);
    // No client name, nickname or id: the reason text is what the client chose to share (FR-16)
    res.json(
      rows.map((r) => ({ ...r, reason: decryptText(r.reason) ?? "", createdAt: r.createdAt.toISOString() })),
    );
  }),
);

sponsorsRouter.post(
  "/sponsorship-applications/:id/decide",
  ...requireAdminOrSponsor,
  ah(async (req, res) => {
    const { approve } = parse(z.object({ approve: z.boolean() }), req.body);
    const [row] = await db
      .select({ app: sponsorshipApplications, sponsorId: sponsorPrograms.sponsorId, userId: clients.userId })
      .from(sponsorshipApplications)
      .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
      .innerJoin(clients, eq(clients.id, sponsorshipApplications.clientId))
      .where(eq(sponsorshipApplications.id, req.params.id!));
    if (!row) throw notFound();
    if (req.user!.role === "SPONSOR" && row.sponsorId !== (await sponsorIdFor(req.user!.id)))
      throw notFound();
    if (row.app.status !== "PENDING") throw badRequest("This request was already decided", "ALREADY_DECIDED");
    await db
      .update(sponsorshipApplications)
      .set({ status: approve ? "APPROVED" : "REJECTED", decidedBy: req.user!.id, decidedAt: new Date() })
      .where(eq(sponsorshipApplications.id, row.app.id));
    await audit(
      req,
      approve ? "sponsorship.approve" : "sponsorship.reject",
      "sponsorship_application",
      row.app.id,
    );
    await notify(row.userId, approve ? "sponsorship_approved" : "sponsorship_rejected", {}, "/sponsored");
    res.json({ ok: true });
  }),
);

// ---------- Sponsor portal ----------
sponsorsRouter.get(
  "/sponsor/me",
  ...requireRole("SPONSOR"),
  ah(async (req, res) => {
    const id = await sponsorIdFor(req.user!.id);
    const [s] = await db.select().from(sponsors).where(eq(sponsors.id, id));
    const programs = await db.select().from(sponsorPrograms).where(eq(sponsorPrograms.sponsorId, id));
    res.json({ id: s!.id, name: s!.name, balanceEtb: s!.balanceEtb, programs });
  }),
);

/**
 * Sponsor report: sessions funded and money used, per program and month. Aggregates only:
 * no client names, ids, professionals or dates of individual sessions.
 */
export async function sponsorReport(sponsorId: string, from: Date, to: Date) {
  const rows = await db
    .select({
      programId: sponsorPrograms.id,
      programName: sponsorPrograms.name,
      month: sql<string>`to_char(${bookings.startsAt} AT TIME ZONE 'Africa/Addis_Ababa', 'YYYY-MM')`,
      status: bookings.status,
      sessions: sql<number>`count(*)::int`,
      amount: sql<number>`coalesce(sum(${bookings.sponsorAmount}), 0)::int`,
    })
    .from(bookings)
    .innerJoin(sponsorshipApplications, eq(sponsorshipApplications.id, bookings.sponsorshipId))
    .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
    .where(
      and(
        eq(sponsorPrograms.sponsorId, sponsorId),
        gte(bookings.startsAt, from),
        lte(bookings.startsAt, to),
        inArray(bookings.status, ["CONFIRMED", "PENDING_ACCEPT", "COMPLETED", "NO_SHOW"]),
      ),
    )
    .groupBy(sponsorPrograms.id, sponsorPrograms.name, sql`3`, bookings.status);
  const out = new Map<
    string,
    {
      programId: string;
      programName: string;
      month: string;
      sessionsFunded: number;
      amountUsedEtb: number;
      upcomingSessions: number;
      reservedEtb: number;
    }
  >();
  for (const r of rows) {
    const key = `${r.programId}|${r.month}`;
    const cur = out.get(key) ?? {
      programId: r.programId,
      programName: r.programName,
      month: r.month,
      sessionsFunded: 0,
      amountUsedEtb: 0,
      upcomingSessions: 0,
      reservedEtb: 0,
    };
    if (r.status === "COMPLETED" || r.status === "NO_SHOW") {
      cur.sessionsFunded += r.sessions;
      cur.amountUsedEtb += r.amount;
    } else {
      cur.upcomingSessions += r.sessions;
      cur.reservedEtb += r.amount;
    }
    out.set(key, cur);
  }
  const [{ approved } = { approved: 0 }] = await db
    .select({ approved: sql<number>`count(*)::int` })
    .from(sponsorshipApplications)
    .innerJoin(sponsorPrograms, eq(sponsorPrograms.id, sponsorshipApplications.programId))
    .where(and(eq(sponsorPrograms.sponsorId, sponsorId), eq(sponsorshipApplications.status, "APPROVED")));
  const lines = [...out.values()].sort(
    (a, b) => a.month.localeCompare(b.month) || a.programName.localeCompare(b.programName),
  );
  return {
    approvedClients: approved,
    totals: {
      sessionsFunded: lines.reduce((a, l) => a + l.sessionsFunded, 0),
      amountUsedEtb: lines.reduce((a, l) => a + l.amountUsedEtb, 0),
      upcomingSessions: lines.reduce((a, l) => a + l.upcomingSessions, 0),
      reservedEtb: lines.reduce((a, l) => a + l.reservedEtb, 0),
    },
    lines,
  };
}

const reportQuery = z.object({ from: z.string().date().optional(), to: z.string().date().optional() });
const range = (q: z.infer<typeof reportQuery>) => ({
  from: q.from ? new Date(`${q.from}T00:00:00+03:00`) : new Date(Date.now() - 365 * 86_400_000),
  to: q.to ? new Date(`${q.to}T23:59:59+03:00`) : new Date(Date.now() + 365 * 86_400_000),
});

sponsorsRouter.get(
  "/sponsor/report",
  ...requireRole("SPONSOR"),
  ah(async (req, res) => {
    const { from, to } = range(parse(reportQuery, req.query));
    res.json(await sponsorReport(await sponsorIdFor(req.user!.id), from, to));
  }),
);

sponsorsRouter.get(
  "/admin/sponsors/:id/report",
  ...requireAdmin,
  ah(async (req, res) => {
    const { from, to } = range(parse(reportQuery, req.query));
    res.json(await sponsorReport(req.params.id!, from, to));
  }),
);

// ---------- Discount codes (admin) ----------
const codeInput = z
  .object({
    code: z
      .string()
      .trim()
      .min(3)
      .max(40)
      .regex(/^[A-Za-z0-9_-]+$/, "Letters, numbers, - and _ only"),
    percentOff: z.number().int().min(1).max(100).nullable().optional(),
    amountOffEtb: z.number().int().min(1).max(1_000_000).nullable().optional(),
    maxUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .refine((c) => (c.percentOff == null) !== (c.amountOffEtb == null), "Choose a percent or an ETB amount");

sponsorsRouter.get(
  "/admin/discount-codes",
  ...requireAdmin,
  ah(async (_req, res) => {
    res.json(await db.select().from(discountCodes).orderBy(desc(discountCodes.createdAt)));
  }),
);

sponsorsRouter.post(
  "/admin/discount-codes",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(codeInput, req.body);
    const code = normalizeCode(input.code);
    const [exists] = await db
      .select({ id: discountCodes.id })
      .from(discountCodes)
      .where(eq(discountCodes.code, code));
    if (exists) throw conflict("This code already exists", "CODE_EXISTS");
    const [d] = await db
      .insert(discountCodes)
      .values({
        code,
        percentOff: input.percentOff ?? null,
        amountOffEtb: input.amountOffEtb ?? null,
        maxUses: input.maxUses ?? null,
        expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
      })
      .returning();
    await audit(req, "discount.create", "discount_code", d!.id);
    res.status(201).json(d);
  }),
);

sponsorsRouter.patch(
  "/admin/discount-codes/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const input = parse(
      z.object({
        isActive: z.boolean().optional(),
        maxUses: z.number().int().min(1).nullable().optional(),
        expiresAt: z.string().datetime().nullable().optional(),
      }),
      req.body,
    );
    const [d] = await db
      .update(discountCodes)
      .set({
        ...input,
        expiresAt:
          input.expiresAt === undefined ? undefined : input.expiresAt ? new Date(input.expiresAt) : null,
      })
      .where(eq(discountCodes.id, req.params.id!))
      .returning();
    if (!d) throw notFound();
    await audit(req, "discount.update", "discount_code", d.id, input);
    res.json(d);
  }),
);
