// Admin API (FR-09, FR-10, SRS 12.7, Prompt 11). Every sensitive view and every decision is audit-logged.
// Roles: SUPER_ADMIN and ADMIN have full access; SUPPORT_AGENT is limited (see support routes).
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  auditLogs,
  bookings,
  clients,
  crisisLines,
  documents,
  earningEntries,
  organizations,
  payouts,
  professionals,
  refundRequests,
  reviewReports,
  reviews,
  supportAgents,
  supportTickets,
  users,
  verificationRecords,
  paymentTransactions,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { decrypt } from "../../lib/crypto";
import { AppError, badRequest, conflict, notFound } from "../../lib/errors";
import { setSetting, getSetting } from "../../lib/settings";
import { ah, parse } from "../../lib/validate";
import { requireAdmin, requireRole } from "../../middleware/auth";
import { signedFileUrl } from "../../providers/storage";
import { hashPassword } from "../auth/auth.service";
import { notify } from "../notifications/notify";
import { processRefund, retryRefund } from "../payments/payment.service";
import { completeness, loadPro, refreshPriceIndex } from "../pro/pro.service";
import { getPayoutSettings, sendPayout } from "../payouts/payouts.service";
import { refreshOrgRating, refreshRating } from "../reviews/reviews.service";
import { orgStaffUserIds } from "../organizations/org-booking.service";
import { onboardingSchema } from "@healconnect/shared";
import { saveOnboarding } from "../pro/pro.service";
import { licenses } from "../../db/schema";

export const adminRouter = Router();
adminRouter.use("/admin", requireAdmin);

const page = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// ---------- Dashboard ----------
adminRouter.get(
  "/admin/stats",
  ah(async (_req, res) => {
    const now = new Date();
    const dayStart = new Date(
      new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10) + "T00:00:00+03:00",
    );
    const weekStart = new Date(dayStart.getTime() - 6 * 86400_000);
    const monthStart = new Date(dayStart.getTime() - 29 * 86400_000);
    const n = (rows: { n: number }[]) => rows[0]?.n ?? 0;
    const [
      pros,
      active,
      pending,
      tele,
      avgFee,
      bToday,
      bWeek,
      completed,
      revenue,
      failed,
      newClients,
      tickets,
      crisisTickets,
      daily,
      split,
    ] = await Promise.all([
      db.select({ n: count() }).from(professionals),
      db
        .select({ n: count() })
        .from(professionals)
        .where(and(eq(professionals.status, "APPROVED"), eq(professionals.isActive, true))),
      db
        .select({ n: count() })
        .from(professionals)
        .where(inArray(professionals.status, ["PENDING_REVIEW"])),
      db
        .select({ n: count() })
        .from(professionals)
        .where(
          and(
            eq(professionals.status, "APPROVED"),
            sql`${professionals.sessionTypes} && ARRAY['VIDEO','VOICE','CHAT']::session_type[]`,
          ),
        ),
      db
        .select({ n: sql<number>`coalesce(round(avg(${professionals.fromPriceEtb})),0)::int` })
        .from(professionals)
        .where(eq(professionals.status, "APPROVED")),
      db
        .select({ n: count() })
        .from(bookings)
        .where(
          and(
            gte(bookings.createdAt, dayStart),
            inArray(bookings.status, ["CONFIRMED", "COMPLETED", "PENDING_ACCEPT"]),
          ),
        ),
      db
        .select({ n: count() })
        .from(bookings)
        .where(
          and(
            gte(bookings.createdAt, weekStart),
            inArray(bookings.status, ["CONFIRMED", "COMPLETED", "PENDING_ACCEPT"]),
          ),
        ),
      db.select({ n: count() }).from(bookings).where(eq(bookings.status, "COMPLETED")),
      db
        .select({
          currency: paymentTransactions.currency,
          total: sql<number>`coalesce(sum(${paymentTransactions.amount} - ${paymentTransactions.refundedAmount}),0)::int`,
        })
        .from(paymentTransactions)
        .where(
          and(
            inArray(paymentTransactions.status, ["SUCCESSFUL", "PARTIALLY_REFUNDED"]),
            gte(paymentTransactions.createdAt, monthStart),
          ),
        )
        .groupBy(paymentTransactions.currency),
      db
        .select({ n: count() })
        .from(paymentTransactions)
        .where(
          and(
            inArray(paymentTransactions.status, ["FAILED", "PENDING"]),
            gte(paymentTransactions.createdAt, weekStart),
          ),
        ),
      db.select({ n: count() }).from(clients).where(gte(clients.createdAt, weekStart)),
      db
        .select({ n: count() })
        .from(supportTickets)
        .where(inArray(supportTickets.status, ["OPEN", "IN_PROGRESS", "ESCALATED"])),
      db
        .select({ n: count() })
        .from(supportTickets)
        .where(
          and(
            eq(supportTickets.isCrisis, true),
            inArray(supportTickets.status, ["OPEN", "IN_PROGRESS", "ESCALATED"]),
          ),
        ),
      db.execute<{ day: string; bookings: number; revenue: number }>(sql`
        SELECT to_char(d::date, 'YYYY-MM-DD') AS day,
          (SELECT count(*)::int FROM ${bookings} b WHERE (b.created_at AT TIME ZONE 'Africa/Addis_Ababa')::date = d::date AND b.status IN ('CONFIRMED','COMPLETED','PENDING_ACCEPT')) AS bookings,
          (SELECT coalesce(sum(p.amount - p.refunded_amount),0)::int FROM ${paymentTransactions} p WHERE (p.created_at AT TIME ZONE 'Africa/Addis_Ababa')::date = d::date AND p.status IN ('SUCCESSFUL','PARTIALLY_REFUNDED') AND p.currency = 'ETB') AS revenue
        FROM generate_series((now() AT TIME ZONE 'Africa/Addis_Ababa')::date - 13, (now() AT TIME ZONE 'Africa/Addis_Ababa')::date, '1 day') d`),
      // Sessions given in the last 30 days (refunds taken off): HealConnect's commission and what was credited
      db
        .select({
          currency: earningEntries.currency,
          commission: sql<number>`coalesce(sum(${earningEntries.commissionAmount}),0)::int`,
          credited: sql<number>`coalesce(sum(${earningEntries.amount}),0)::int`,
        })
        .from(earningEntries)
        .where(
          and(
            inArray(earningEntries.type, ["SESSION_EARNING", "REFUND_REVERSAL"]),
            gte(earningEntries.createdAt, monthStart),
          ),
        )
        .groupBy(earningEntries.currency),
    ]);
    const splitOf = (c: "ETB" | "USD") => split.find((r) => r.currency === c);
    res.json({
      professionals: {
        total: n(pros),
        active: n(active),
        pendingReview: n(pending),
        telehealth: n(tele),
        averageFeeEtb: n(avgFee),
      },
      bookings: { today: n(bToday), week: n(bWeek), completedSessions: n(completed) },
      revenue30d: {
        ETB: revenue.find((r) => r.currency === "ETB")?.total ?? 0,
        USD: revenue.find((r) => r.currency === "USD")?.total ?? 0,
      },
      commission30d: { ETB: splitOf("ETB")?.commission ?? 0, USD: splitOf("USD")?.commission ?? 0 },
      credited30d: { ETB: splitOf("ETB")?.credited ?? 0, USD: splitOf("USD")?.credited ?? 0 },
      failedOrPendingPayments7d: n(failed),
      newClients7d: n(newClients),
      openTickets: n(tickets),
      openCrisisTickets: n(crisisTickets),
      daily: daily.rows,
    });
  }),
);

// ---------- Professionals: verification queue and management ----------
adminRouter.get(
  "/admin/professionals",
  ah(async (req, res) => {
    const q = parse(
      page.extend({
        status: z.string().optional(),
        q: z.string().max(100).optional(),
        changes: z.enum(["true"]).optional(),
      }),
      req.query,
    );
    const where: SQL[] = [];
    if (q.status)
      where.push(
        inArray(
          professionals.status,
          q.status.split(",") as (typeof professionals.status.enumValues)[number][],
        ),
      );
    if (q.changes) where.push(sql`${professionals.pendingChanges} IS NOT NULL`);
    if (q.q) {
      const like = `%${q.q}%`;
      where.push(
        or(
          ilike(professionals.fullName, like),
          ilike(users.email, like),
          sql`EXISTS (SELECT 1 FROM professional_specializations ps JOIN specializations s ON s.id = ps.specialization_id WHERE ps.professional_id = ${professionals.id} AND s.name_en ILIKE ${like})`,
        )!,
      );
    }
    const cond = where.length ? and(...where) : undefined;
    const rows = await db
      .select({
        id: professionals.id,
        fullName: professionals.fullName,
        title: professionals.title,
        type: professionals.type,
        status: professionals.status,
        isActive: professionals.isActive,
        city: professionals.city,
        email: users.email,
        submittedAt: professionals.submittedAt,
        ratingAvg: professionals.ratingAvg,
        fromPriceEtb: professionals.fromPriceEtb,
        hasPendingChanges: sql<boolean>`${professionals.pendingChanges} IS NOT NULL`,
      })
      .from(professionals)
      .innerJoin(users, eq(users.id, professionals.userId))
      .where(cond)
      .orderBy(
        q.status?.includes("PENDING_REVIEW") ? asc(professionals.submittedAt) : asc(professionals.fullName),
      )
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const [{ total }] = (await db
      .select({ total: count() })
      .from(professionals)
      .innerJoin(users, eq(users.id, professionals.userId))
      .where(cond)) as [{ total: number }];
    res.json({ items: rows, total, page: q.page, pageSize: q.pageSize });
  }),
);

adminRouter.get(
  "/admin/professionals/:id",
  ah(async (req, res) => {
    const p = await loadPro(req.params.id!);
    const docs = await db.select().from(documents).where(eq(documents.ownerProfessionalId, p.id));
    const history = await db
      .select({
        id: verificationRecords.id,
        decision: verificationRecords.decision,
        reason: verificationRecords.reason,
        createdAt: verificationRecords.createdAt,
        actorEmail: users.email,
      })
      .from(verificationRecords)
      .leftJoin(users, eq(users.id, verificationRecords.actorUserId))
      .where(eq(verificationRecords.professionalId, p.id))
      .orderBy(desc(verificationRecords.createdAt));
    await audit(req, "professional.view_application", "professional", p.id);
    res.json({
      ...p,
      user: undefined,
      email: p.user.email,
      phone: p.user.phone,
      specializations: p.specializations.map((s) => ({
        slug: s.specialization.slug,
        name: s.specialization.nameEn,
      })),
      languages: p.languages.map((l) => l.languageCode),
      documents: docs.map((d) => ({
        id: d.id,
        kind: d.kind,
        fileName: d.fileName,
        mimeType: d.mimeType,
        url: signedFileUrl(d.storageKey, d.fileName, d.mimeType),
        createdAt: d.createdAt,
      })),
      completeness: completeness(p),
      history,
    });
  }),
);

const decisionSchema = z.object({ reason: z.string().trim().max(1000).optional() });

adminRouter.post(
  "/admin/professionals/:id/:decision(approve|reject|request-info|suspend|reactivate)",
  ah(async (req, res) => {
    const { reason } = parse(decisionSchema, req.body);
    const decision = req.params.decision!;
    const [p] = await db.select().from(professionals).where(eq(professionals.id, req.params.id!));
    if (!p) throw notFound();
    if ((decision === "reject" || decision === "request-info") && !reason)
      throw badRequest("Please write a reason for the professional", "REASON_REQUIRED");

    const map = {
      approve: { status: "APPROVED", record: "APPROVED", event: "application_approved" },
      reject: { status: "REJECTED", record: "REJECTED", event: "application_rejected" },
      "request-info": { status: "NEEDS_INFO", record: "NEEDS_INFO", event: "application_needs_info" },
      suspend: { status: "SUSPENDED", record: "SUSPENDED", event: null },
      reactivate: { status: "APPROVED", record: "REACTIVATED", event: null },
    } as const;
    const m = map[decision as keyof typeof map];

    await db.transaction(async (tx) => {
      const set: Partial<typeof professionals.$inferInsert> = {
        status: m.status,
        rejectionReason: decision === "approve" || decision === "reactivate" ? null : (reason ?? null),
      };
      if (decision === "approve") {
        set.approvedAt = p.approvedAt ?? new Date();
        // Apply pending changes to type or license (Prompt 6)
        const pending = p.pendingChanges as {
          type?: typeof p.type;
          license?: { number: string; issuedBy: string; expiresAt?: string };
        } | null;
        if (pending?.type) set.type = pending.type;
        if (pending?.license) {
          await tx.delete(licenses).where(eq(licenses.professionalId, p.id));
          await tx.insert(licenses).values({
            professionalId: p.id,
            number: pending.license.number,
            issuedBy: pending.license.issuedBy,
            expiresAt: pending.license.expiresAt ?? null,
            verifiedAt: new Date(),
          });
        } else
          await tx.update(licenses).set({ verifiedAt: new Date() }).where(eq(licenses.professionalId, p.id));
        set.pendingChanges = null;
      }
      if (decision === "reject" && p.status === "APPROVED" && p.pendingChanges) {
        // Rejecting a change request keeps the professional live with the old values
        set.status = "APPROVED";
        set.pendingChanges = null;
      }
      if (decision === "request-info" && p.status === "APPROVED" && p.pendingChanges) {
        // ADM-05: a question about a change request applies to the change only. The professional stays
        // approved and in search; the question is kept with the change so the portal can show it.
        set.status = "APPROVED";
        set.rejectionReason = null;
        set.pendingChanges = { ...(p.pendingChanges as Record<string, unknown>), infoRequest: reason };
      }
      await tx.update(professionals).set(set).where(eq(professionals.id, p.id));
      await tx.insert(verificationRecords).values({
        professionalId: p.id,
        actorUserId: req.user!.id,
        decision: m.record,
        reason: reason ?? null,
      });
    });
    await audit(req, `professional.${decision}`, "professional", p.id, { reason });
    if (m.event) await notify(p.userId, m.event, {}, "/pro");
    res.json({ ok: true });
  }),
);

adminRouter.patch(
  "/admin/professionals/:id",
  ah(async (req, res) => {
    const body = parse(
      z.object({ isActive: z.boolean().optional(), data: onboardingSchema.optional() }),
      req.body,
    );
    const [p] = await db.select().from(professionals).where(eq(professionals.id, req.params.id!));
    if (!p) throw notFound();
    if (body.isActive !== undefined)
      await db.update(professionals).set({ isActive: body.isActive }).where(eq(professionals.id, p.id));
    if (body.data) {
      // Admin edits apply directly (no review loop): temporarily treat as draft for type/license
      const { professionalType, license, ...rest } = body.data;
      await saveOnboarding(p.id, rest, undefined, req.user!.id);
      if (professionalType)
        await db.update(professionals).set({ type: professionalType }).where(eq(professionals.id, p.id));
      if (license) {
        await db.delete(licenses).where(eq(licenses.professionalId, p.id));
        await db.insert(licenses).values({
          professionalId: p.id,
          number: license.number,
          issuedBy: license.issuedBy,
          expiresAt: license.expiresAt ?? null,
        });
      }
      if (rest.fees) await refreshPriceIndex(p.id);
    }
    await audit(req, "professional.edit", "professional", p.id, {
      fields: Object.keys(body.data ?? {}),
      isActive: body.isActive,
    });
    res.json({ ok: true });
  }),
);

adminRouter.delete(
  "/admin/professionals/:id",
  ah(async (req, res) => {
    const [{ n }] = (await db
      .select({ n: count() })
      .from(bookings)
      .where(eq(bookings.professionalId, req.params.id!))) as [{ n: number }];
    if (n > 0)
      throw conflict("This professional has bookings. Deactivate the profile instead.", "HAS_BOOKINGS");
    const [p] = await db.select().from(professionals).where(eq(professionals.id, req.params.id!));
    if (!p) throw notFound();
    const [org] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.ownerProfessionalId, p.id));
    if (org)
      throw conflict(
        "This professional owns an organization. Deactivate the profile instead.",
        "HAS_ORGANIZATION",
      );
    await db.delete(users).where(eq(users.id, p.userId));
    await audit(req, "professional.delete", "professional", p.id);
    res.status(204).end();
  }),
);

// ---------- Payments, refunds, payouts (SRS 12.7) ----------
const paymentFilters = page.extend({
  q: z.string().max(80).optional(),
  status: z.string().optional(),
  method: z.string().optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
});

function paymentWhere(f: z.infer<typeof paymentFilters>) {
  const w: SQL[] = [];
  if (f.q) w.push(ilike(paymentTransactions.reference, `%${f.q}%`));
  if (f.status)
    w.push(
      inArray(
        paymentTransactions.status,
        f.status.split(",") as (typeof paymentTransactions.status.enumValues)[number][],
      ),
    );
  if (f.method) w.push(eq(paymentTransactions.methodCode, f.method));
  if (f.from) w.push(gte(paymentTransactions.createdAt, new Date(`${f.from}T00:00:00+03:00`)));
  if (f.to) w.push(lte(paymentTransactions.createdAt, new Date(`${f.to}T23:59:59+03:00`)));
  return w.length ? and(...w) : undefined;
}

const paymentCols = {
  id: paymentTransactions.id,
  reference: paymentTransactions.reference,
  amount: paymentTransactions.amount,
  currency: paymentTransactions.currency,
  status: paymentTransactions.status,
  provider: paymentTransactions.providerCode,
  method: paymentTransactions.methodCode,
  refundedAmount: paymentTransactions.refundedAmount,
  bookingId: paymentTransactions.bookingId,
  createdAt: paymentTransactions.createdAt,
  clientNickname: clients.nickname,
  // The split of the session fee (fixed at booking). Package payments are split per session when given.
  isPackage: sql<boolean>`${paymentTransactions.clientPackageId} is not null`,
  commissionPercent: bookings.commissionPercent,
  commissionAmount: bookings.commissionAmount,
  payeeAmount: bookings.payeeAmount,
  payeeIsOrganization: sql<boolean>`${bookings.organizationId} is not null`,
};

adminRouter.get(
  "/admin/payments",
  ah(async (req, res) => {
    const f = parse(paymentFilters, req.query);
    const where = paymentWhere(f);
    const items = await db
      .select(paymentCols)
      .from(paymentTransactions)
      .innerJoin(clients, eq(clients.id, paymentTransactions.clientId))
      .leftJoin(bookings, eq(bookings.id, paymentTransactions.bookingId))
      .where(where)
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);
    const [{ total }] = (await db.select({ total: count() }).from(paymentTransactions).where(where)) as [
      { total: number },
    ];
    res.json({ items, total, page: f.page, pageSize: f.pageSize });
  }),
);

/** Revenue report export (CSV). No client names, only references and nicknames. */
adminRouter.get(
  "/admin/payments/export.csv",
  ah(async (req, res) => {
    const f = parse(paymentFilters.extend({ pageSize: z.coerce.number().default(100) }), req.query);
    const rows = await db
      .select(paymentCols)
      .from(paymentTransactions)
      .innerJoin(clients, eq(clients.id, paymentTransactions.clientId))
      .leftJoin(bookings, eq(bookings.id, paymentTransactions.bookingId))
      .where(paymentWhere(f))
      .orderBy(desc(paymentTransactions.createdAt))
      .limit(50_000);
    const esc = (v: unknown) => {
      const s = v instanceof Date ? v.toISOString() : String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = [
      "reference",
      "created_at",
      "status",
      "amount",
      "refunded",
      "currency",
      "provider",
      "method",
      "commission_percent",
      "commission",
      "payee_share",
      "payee",
    ];
    const lines = rows.map((r) =>
      [
        r.reference,
        r.createdAt,
        r.status,
        r.amount,
        r.refundedAmount,
        r.currency,
        r.provider,
        r.method,
        r.isPackage ? "" : (r.commissionPercent ?? ""),
        r.isPackage ? "" : (r.commissionAmount ?? ""),
        r.isPackage ? "" : (r.payeeAmount ?? ""),
        r.isPackage
          ? "package (split per session)"
          : r.bookingId
            ? r.payeeIsOrganization
              ? "organization"
              : "professional"
            : "",
      ]
        .map(esc)
        .join(","),
    );
    await audit(req, "payments.export", "payment", null, { rows: rows.length });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="healconnect-revenue-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send([header.join(","), ...lines].join("\n"));
  }),
);

adminRouter.post(
  "/admin/payments/:id/refund",
  ah(async (req, res) => {
    const { amount, reason } = parse(
      z.object({ amount: z.number().int().min(1), reason: z.string().trim().min(3).max(300) }),
      req.body,
    );
    const r = await processRefund(req.params.id!, amount, reason, {
      automatic: false,
      decidedBy: req.user!.id,
      requestedBy: req.user!.id,
    });
    await audit(req, "payment.refund", "payment", req.params.id, { amount, reason, status: r?.status });
    refundResult(r);
    res.json(r);
  }),
);

/** The provider refused or errored: answer with an error so the console never shows it as done (ADM-01). */
function refundResult(r: { status: string; failureReason: string | null } | null) {
  if (r?.status === "FAILED")
    throw new AppError(
      502,
      "REFUND_FAILED",
      `The refund failed: ${r.failureReason ?? "the payment provider did not accept it"}. It is listed under Refunds, where you can try again.`,
    );
}

adminRouter.post(
  "/admin/refunds/:id/retry",
  ah(async (req, res) => {
    const r = await retryRefund(req.params.id!);
    await audit(req, "refund.retry", "refund", req.params.id, { status: r.status });
    refundResult(r);
    res.json(r);
  }),
);

adminRouter.get(
  "/admin/refunds",
  ah(async (req, res) => {
    const { status } = parse(z.object({ status: z.string().optional() }), req.query);
    const rows = await db
      .select({
        id: refundRequests.id,
        amount: refundRequests.amount,
        reason: refundRequests.reason,
        status: refundRequests.status,
        failureReason: refundRequests.failureReason,
        isAutomatic: refundRequests.isAutomatic,
        createdAt: refundRequests.createdAt,
        reference: paymentTransactions.reference,
        currency: paymentTransactions.currency,
        paymentId: refundRequests.paymentId,
      })
      .from(refundRequests)
      .innerJoin(paymentTransactions, eq(paymentTransactions.id, refundRequests.paymentId))
      .where(
        status
          ? inArray(
              refundRequests.status,
              status.split(",") as (typeof refundRequests.status.enumValues)[number][],
            )
          : undefined,
      )
      .orderBy(desc(refundRequests.createdAt))
      .limit(200);
    res.json(rows);
  }),
);

adminRouter.get(
  "/admin/payouts",
  ah(async (req, res) => {
    const { status } = parse(z.object({ status: z.string().optional() }), req.query);
    const rows = await db
      .select({
        id: payouts.id,
        amount: payouts.amount,
        currency: payouts.currency,
        method: payouts.method,
        accountName: payouts.accountName,
        accountNumberMasked: payouts.accountNumberMasked,
        bankName: payouts.bankName,
        status: payouts.status,
        createdAt: payouts.createdAt,
        feeAmount: payouts.feeAmount,
        feePercent: payouts.feePercent,
        automatic: payouts.automatic,
        failureReason: payouts.failureReason,
        fromList: sql<boolean>`${payouts.bankCode} is not null`,
        // Stage O6: paid to a professional or to an organization (one list, a "Paid to" column)
        professional: sql<string>`coalesce(${professionals.fullName}, ${organizations.name})`,
        payeeKind: sql<
          "PROFESSIONAL" | "ORGANIZATION"
        >`case when ${payouts.organizationId} is null then 'PROFESSIONAL' else 'ORGANIZATION' end`,
      })
      .from(payouts)
      .leftJoin(professionals, eq(professionals.id, payouts.professionalId))
      .leftJoin(organizations, eq(organizations.id, payouts.organizationId))
      .where(
        status
          ? inArray(payouts.status, status.split(",") as (typeof payouts.status.enumValues)[number][])
          : undefined,
      )
      .orderBy(desc(payouts.createdAt));
    res.json(rows);
  }),
);

/** Full account number for making the transfer (ADM-04). Admins only; every view is in the audit log. */
adminRouter.get(
  "/admin/payouts/:id/account",
  ah(async (req, res) => {
    const [p] = await db.select().from(payouts).where(eq(payouts.id, req.params.id!));
    if (!p) throw notFound();
    await audit(req, "payout.account_viewed", "payout", p.id);
    res.json({
      method: p.method,
      bankName: p.bankName,
      accountName: p.accountName,
      accountNumber: decrypt(p.accountNumberEncrypted),
    });
  }),
);

const payoutActionSchema = z.object({
  reason: z.string().trim().min(3).max(1000).optional(),
  // The bank or telebirr transfer reference, kept in the audit log (ADM-04)
  transferReference: z.string().trim().min(3).max(100).optional(),
});

adminRouter.post(
  "/admin/payouts/:id/:action(approve|reject|mark-paid)",
  ah(async (req, res) => {
    const { reason, transferReference } = parse(payoutActionSchema, req.body);
    const [p] = await db.select().from(payouts).where(eq(payouts.id, req.params.id!));
    if (!p) throw notFound();
    const action = req.params.action!;
    // ADM-04: a rejection is explained to the professional; a payment is traceable to the transfer
    if (action === "reject" && !reason)
      throw badRequest("Please write a reason for the professional", "REASON_REQUIRED");
    if (action === "mark-paid" && !transferReference)
      throw badRequest("Enter the transfer reference", "TRANSFER_REFERENCE_REQUIRED");
    if (action === "approve" && p.status !== "REQUESTED")
      throw badRequest("Only requested payouts can be approved", "PAYOUT_NOT_REQUESTED");
    if (action === "mark-paid" && p.status !== "APPROVED")
      throw badRequest("Approve the payout first", "PAYOUT_NOT_APPROVED");
    if (action === "reject" && !["REQUESTED", "APPROVED"].includes(p.status))
      throw badRequest("This payout cannot be rejected", "PAYOUT_NOT_REJECTABLE");
    // With Chapa transfers on, approving sends the money (the payee gets the amount minus the fee).
    // Without them, or for an account typed in by hand, the admin sends it and marks it paid.
    if (action === "approve" && p.bankCode && (await getPayoutSettings()).transfersEnabled) {
      await sendPayout(p.id, req.user!.id);
      await audit(req, "payout.approve_and_send", "payout", p.id);
      const [after] = await db
        .select({ status: payouts.status, failureReason: payouts.failureReason })
        .from(payouts)
        .where(eq(payouts.id, p.id));
      res.json({ ok: true, sent: true, status: after?.status, failureReason: after?.failureReason ?? null });
      return;
    }
    await db.transaction(async (tx) => {
      if (action === "approve")
        await tx
          .update(payouts)
          .set({ status: "APPROVED", decidedBy: req.user!.id, decidedAt: new Date() })
          .where(eq(payouts.id, p.id));
      if (action === "mark-paid")
        await tx.update(payouts).set({ status: "PAID", paidAt: new Date() }).where(eq(payouts.id, p.id));
      if (action === "reject") {
        await tx
          .update(payouts)
          .set({
            status: "REJECTED",
            rejectReason: reason ?? null,
            decidedBy: req.user!.id,
            decidedAt: new Date(),
          })
          .where(eq(payouts.id, p.id));
        // Give the reserved amount back
        await tx.insert(earningEntries).values({
          professionalId: p.professionalId,
          organizationId: p.organizationId,
          payoutId: p.id,
          type: "ADJUSTMENT",
          amount: p.amount,
          currency: p.currency,
          description: "Payout rejected",
        });
      }
    });
    await audit(req, `payout.${action}`, "payout", p.id, { reason, transferReference });
    if (action === "mark-paid") {
      // An organization's payout is announced to its owner
      const [pro] = p.organizationId
        ? await db
            .select({ userId: professionals.userId })
            .from(organizations)
            .innerJoin(professionals, eq(professionals.id, organizations.ownerProfessionalId))
            .where(eq(organizations.id, p.organizationId))
        : await db
            .select({ userId: professionals.userId })
            .from(professionals)
            .where(eq(professionals.id, p.professionalId!));
      if (pro)
        await notify(
          pro.userId,
          "payout_paid",
          { amount: `${p.amount - p.feeAmount} ${p.currency}` },
          p.organizationId ? "/org/earnings" : "/pro/earnings",
        );
    }
    res.json({ ok: true });
  }),
);

// ---------- Bookings and clients ----------
adminRouter.get(
  "/admin/bookings",
  ah(async (req, res) => {
    const f = parse(
      page.extend({
        status: z.string().optional(),
        from: z.string().date().optional(),
        to: z.string().date().optional(),
      }),
      req.query,
    );
    const w: SQL[] = [];
    if (f.status)
      w.push(inArray(bookings.status, f.status.split(",") as (typeof bookings.status.enumValues)[number][]));
    if (f.from) w.push(gte(bookings.startsAt, new Date(`${f.from}T00:00:00+03:00`)));
    if (f.to) w.push(lte(bookings.startsAt, new Date(`${f.to}T23:59:59+03:00`)));
    const where = w.length ? and(...w) : undefined;
    const items = await db
      .select({
        id: bookings.id,
        startsAt: bookings.startsAt,
        status: bookings.status,
        sessionType: bookings.sessionType,
        price: bookings.price,
        currency: bookings.currency,
        kind: bookings.kind,
        client: clients.nickname,
        professional: professionals.fullName,
      })
      .from(bookings)
      .innerJoin(clients, eq(clients.id, bookings.clientId))
      .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
      .where(where)
      .orderBy(desc(bookings.startsAt))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);
    const [{ total }] = (await db.select({ total: count() }).from(bookings).where(where)) as [
      { total: number },
    ];
    res.json({ items, total, page: f.page, pageSize: f.pageSize });
  }),
);

/** Clients list respects anonymity: nickname only, no real names, phones or emails (Prompt 11). */
adminRouter.get(
  "/admin/clients",
  ah(async (req, res) => {
    const f = parse(page.extend({ q: z.string().max(60).optional() }), req.query);
    const where = f.q ? ilike(clients.nickname, `%${f.q}%`) : undefined;
    const items = await db
      .select({
        id: clients.id,
        nickname: clients.nickname,
        isAnonymous: clients.isAnonymous,
        city: clients.city,
        country: clients.country,
        createdAt: clients.createdAt,
        bookings: sql<number>`(SELECT count(*)::int FROM ${bookings} WHERE ${bookings.clientId} = ${clients.id})`,
        active: users.isActive,
      })
      .from(clients)
      .innerJoin(users, eq(users.id, clients.userId))
      .where(where)
      .orderBy(desc(clients.createdAt))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);
    const [{ total }] = (await db.select({ total: count() }).from(clients).where(where)) as [
      { total: number },
    ];
    res.json({ items, total, page: f.page, pageSize: f.pageSize });
  }),
);

// ---------- Review moderation (FR-24) ----------
adminRouter.get(
  "/admin/reviews",
  ah(async (req, res) => {
    const { status } = parse(
      z.object({ status: z.enum(["PENDING", "APPROVED", "REJECTED", "REPORTED"]).default("PENDING") }),
      req.query,
    );
    const where =
      status === "REPORTED"
        ? sql`EXISTS (SELECT 1 FROM ${reviewReports} WHERE ${reviewReports.reviewId} = ${reviews.id})`
        : eq(reviews.status, status);
    const rows = await db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        text: reviews.text,
        tags: reviews.tags,
        status: reviews.status,
        reply: reviews.reply,
        createdAt: reviews.createdAt,
        professional: professionals.fullName,
        // Stage O6: set when the review is about an organization (the member is shown to admins only)
        organization: organizations.name,
        client: clients.nickname,
        isAnonymous: reviews.isAnonymous,
        reports: sql<number>`(SELECT count(*)::int FROM ${reviewReports} WHERE ${reviewReports.reviewId} = ${reviews.id})`,
        // ADM-15: why it was reported, not only how often
        reportReasons: sql<
          string[]
        >`(SELECT coalesce(array_agg(${reviewReports.reason} ORDER BY ${reviewReports.createdAt}), '{}') FROM ${reviewReports} WHERE ${reviewReports.reviewId} = ${reviews.id})`,
      })
      .from(reviews)
      .innerJoin(professionals, eq(professionals.id, reviews.professionalId))
      .leftJoin(organizations, eq(organizations.id, reviews.organizationId))
      .innerJoin(clients, eq(clients.id, reviews.clientId))
      .where(where)
      .orderBy(asc(reviews.createdAt))
      .limit(100);
    res.json(rows);
  }),
);

adminRouter.post(
  "/admin/reviews/:id/:action(approve|reject)",
  ah(async (req, res) => {
    const { reason } = parse(decisionSchema, req.body);
    const [r] = await db.select().from(reviews).where(eq(reviews.id, req.params.id!));
    if (!r) throw notFound();
    const approve = req.params.action === "approve";
    await db
      .update(reviews)
      .set({
        status: approve ? "APPROVED" : "REJECTED",
        moderatedById: req.user!.id,
        moderatedAt: new Date(),
        rejectReason: approve ? null : (reason ?? null),
      })
      .where(eq(reviews.id, r.id));
    if (r.organizationId) await refreshOrgRating(r.organizationId);
    else await refreshRating(r.professionalId);
    await audit(req, `review.${req.params.action}`, "review", r.id, { reason });
    if (approve && r.organizationId) {
      // The owner and managers are told; the member is not (the review is about the organization)
      for (const userId of await orgStaffUserIds(r.organizationId))
        await notify(userId, "org_review_received", {}, "/org/reviews");
    } else if (approve) {
      const [p] = await db
        .select({ userId: professionals.userId })
        .from(professionals)
        .where(eq(professionals.id, r.professionalId));
      await notify(p!.userId, "review_received", {}, "/pro");
    }
    res.json({ ok: true });
  }),
);

// ---------- Support agents ----------
adminRouter.get(
  "/admin/agents",
  ah(async (_req, res) => {
    res.json(
      await db
        .select({
          id: supportAgents.id,
          displayName: supportAgents.displayName,
          languages: supportAgents.languages,
          isOnline: supportAgents.isOnline,
          email: users.email,
          active: users.isActive,
          twoFactorEnabled: users.twoFactorEnabled,
        })
        .from(supportAgents)
        .innerJoin(users, eq(users.id, supportAgents.userId)),
    );
  }),
);

adminRouter.post(
  "/admin/agents",
  ...requireRole("SUPER_ADMIN", "ADMIN"),
  ah(async (req, res) => {
    const input = parse(
      z.object({
        email: z.string().email().toLowerCase(),
        displayName: z.string().min(2).max(60),
        languages: z.array(z.string().length(2)).default(["am", "en"]),
        tempPassword: z.string().min(10).max(100),
      }),
      req.body,
    );
    const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (exists) throw conflict("This email already has an account", "EMAIL_TAKEN");
    const agent = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({
          role: "SUPPORT_AGENT",
          email: input.email,
          passwordHash: await hashPassword(input.tempPassword),
        })
        .returning();
      const [a] = await tx
        .insert(supportAgents)
        .values({ userId: u!.id, displayName: input.displayName, languages: input.languages })
        .returning();
      return a!;
    });
    await audit(req, "agent.create", "support_agent", agent.id);
    res.status(201).json(agent);
  }),
);

// ---------- Settings and crisis lines ----------
adminRouter.get(
  "/admin/settings",
  ah(async (_req, res) => {
    res.json({
      commissionPercent: await getSetting("platform_commission_percent", 15),
      callCenterNumber: await getSetting("call_center_number", ""),
      cancellationPolicy: await getSetting("cancellation_policy", {
        fullRefundHours: 24,
        halfRefundHours: 4,
        maxReschedules: 2,
      }),
      matchingWeights: await getSetting("matching_weights", {}),
      // Stage O7: documents the organization application suggests (one per line; any document is accepted)
      orgDocumentSuggestions: await getSetting<string[]>("org_document_suggestions", []),
      // Payouts: waiting period, fee, Chapa transfers and the daily automatic limit
      payouts: await getPayoutSettings(),
    });
  }),
);

adminRouter.put(
  "/admin/settings",
  ...requireRole("SUPER_ADMIN"),
  ah(async (req, res) => {
    const input = parse(
      z.object({
        commissionPercent: z.number().min(0).max(50).optional(),
        callCenterNumber: z.string().max(20).optional(),
        cancellationPolicy: z
          .object({
            fullRefundHours: z.number().min(0).max(168),
            halfRefundHours: z.number().min(0).max(168),
            maxReschedules: z.number().int().min(0).max(10),
          })
          .optional(),
        matchingWeights: z.record(z.number().min(0).max(100)).optional(),
        orgDocumentSuggestions: z.array(z.string().trim().min(2).max(150)).max(15).optional(),
        payouts: z
          .object({
            holdHours: z.number().int().min(0).max(720),
            feePercent: z.number().min(0).max(20),
            transfersEnabled: z.boolean(),
            autoDailyLimitEtb: z.number().int().min(0).max(1_000_000),
          })
          .optional(),
      }),
      req.body,
    );
    if (input.commissionPercent !== undefined)
      await setSetting("platform_commission_percent", input.commissionPercent);
    if (input.callCenterNumber !== undefined) await setSetting("call_center_number", input.callCenterNumber);
    if (input.cancellationPolicy) await setSetting("cancellation_policy", input.cancellationPolicy);
    if (input.matchingWeights) await setSetting("matching_weights", input.matchingWeights);
    if (input.orgDocumentSuggestions)
      await setSetting("org_document_suggestions", input.orgDocumentSuggestions);
    if (input.payouts) await setSetting("payout_settings", input.payouts);
    await audit(req, "settings.update", "settings", null, input);
    res.json({ ok: true });
  }),
);

const crisisSchema = z.object({
  name: z.string().min(2).max(80),
  phone: z.string().min(3).max(20),
  description: z.string().max(200).nullable().optional(),
  available: z.string().max(40).nullable().optional(),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});
adminRouter.get(
  "/admin/crisis-lines",
  ah(async (_req, res) => res.json(await db.select().from(crisisLines).orderBy(asc(crisisLines.sortOrder)))),
);
adminRouter.post(
  "/admin/crisis-lines",
  ah(async (req, res) => {
    const [row] = await db.insert(crisisLines).values(parse(crisisSchema, req.body)).returning();
    await audit(req, "crisis_line.create", "crisis_line", row!.id);
    res.status(201).json(row);
  }),
);
/** SAF-10: the website must always have a crisis number to show. The last active line cannot go. */
async function assertNotLastActiveLine(id: string) {
  const active = await db
    .select({ id: crisisLines.id })
    .from(crisisLines)
    .where(eq(crisisLines.isActive, true));
  if (active.length === 1 && active[0]!.id === id)
    throw conflict("Add or switch on another crisis line first", "LAST_CRISIS_LINE");
}

adminRouter.put(
  "/admin/crisis-lines/:id",
  ah(async (req, res) => {
    const input = parse(crisisSchema, req.body);
    if (input.isActive === false) await assertNotLastActiveLine(req.params.id!);
    const [row] = await db
      .update(crisisLines)
      .set(input)
      .where(eq(crisisLines.id, req.params.id!))
      .returning();
    if (!row) throw notFound();
    await audit(req, "crisis_line.update", "crisis_line", row.id);
    res.json(row);
  }),
);
adminRouter.delete(
  "/admin/crisis-lines/:id",
  ah(async (req, res) => {
    await assertNotLastActiveLine(req.params.id!);
    await db.delete(crisisLines).where(eq(crisisLines.id, req.params.id!));
    await audit(req, "crisis_line.delete", "crisis_line", req.params.id);
    res.status(204).end();
  }),
);

// ---------- Audit log ----------
adminRouter.get(
  "/admin/audit",
  ah(async (req, res) => {
    const f = parse(
      page.extend({ action: z.string().max(60).optional(), entityId: z.string().max(60).optional() }),
      req.query,
    );
    const w: SQL[] = [];
    if (f.action) w.push(ilike(auditLogs.action, `%${f.action}%`));
    if (f.entityId) w.push(eq(auditLogs.entityId, f.entityId));
    const where = w.length ? and(...w) : undefined;
    const items = await db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        ip: auditLogs.ip,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        actorEmail: users.email,
        actorRole: users.role,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorUserId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);
    const [{ total }] = (await db.select({ total: count() }).from(auditLogs).where(where)) as [
      { total: number },
    ];
    res.json({ items, total, page: f.page, pageSize: f.pageSize });
  }),
);
