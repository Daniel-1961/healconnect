// Organizations, stage O1 (docs/organizations-plan.md): a professional applies to create an organization,
// uploads documents that show it is legal, and sends it for review. Platform admins approve, ask for more,
// reject, suspend or reactivate. Members, calendar, subscription and bookings come in later stages.
import {
  ORG_DOCUMENT_KINDS,
  ORG_MAX_DOCUMENTS,
  orgDetailsSchema,
  type AdminOrganizationDetail,
  type AdminOrganizationRow,
  type OrganizationDto,
  type OrgMissing,
} from "@healconnect/shared";
import { and, asc, count, desc, eq, gt, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { cancelBooking } from "../booking/booking.service";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  bookings,
  documents,
  organizationStaff,
  organizationVerificationRecords,
  organizations,
  professionals,
  users,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { getSetting } from "../../lib/settings";
import { encrypt, randomToken } from "../../lib/crypto";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { professionalIdOf, requireAdmin, requireProfessional } from "../../middleware/auth";
import { getStorage, signedFileUrl } from "../../providers/storage";
import { slugify } from "../auth/auth.service";
import { storeUpload, uploadSingle } from "../documents/upload";
import { notify } from "../notifications/notify";
import { onOrgApproved } from "./subscriptions.service";

export const organizationsRouter = Router();

type Org = typeof organizations.$inferSelect;
type Status = Org["status"];

/** The owner can change the application only while it is theirs to work on, not while it is being reviewed. */
const EDITABLE: Status[] = ["DRAFT", "NEEDS_INFO", "REJECTED"];

async function ownOrg(professionalId: string): Promise<Org | undefined> {
  const [o] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.ownerProfessionalId, professionalId));
  return o;
}
async function requireOwnOrg(professionalId: string): Promise<Org> {
  const o = await ownOrg(professionalId);
  if (!o) throw notFound("You have not started an organization yet", "ORG_NOT_FOUND");
  return o;
}

async function orgDocs(organizationId: string) {
  return db
    .select()
    .from(documents)
    .where(and(eq(documents.ownerOrganizationId, organizationId), isNull(documents.deletedAt)))
    .orderBy(asc(documents.createdAt));
}

export function orgMissing(o: Org, documentCount: number): OrgMissing[] {
  const missing: OrgMissing[] = [];
  if (!o.name || o.name.trim().length < 3) missing.push("name");
  if (!o.description || o.description.trim().length < 50) missing.push("description");
  if (o.languages.length === 0) missing.push("languages");
  if (!o.phone) missing.push("phone");
  if (!o.email) missing.push("email");
  if (!o.payoutMethod || !o.payoutAccountNumberEncrypted) missing.push("payout");
  if (documentCount === 0) missing.push("documents");
  return missing;
}

function payoutOf(o: Org): OrganizationDto["payout"] {
  if (!o.payoutMethod || !o.payoutAccountName || !o.payoutAccountNumberMasked) return null;
  return {
    method: o.payoutMethod,
    accountName: o.payoutAccountName,
    accountNumberMasked: o.payoutAccountNumberMasked,
    bankName: o.payoutBankName,
  };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function baseDto(o: Org) {
  return {
    id: o.id,
    slug: o.slug,
    name: o.name,
    description: o.description,
    languages: o.languages,
    phone: o.phone,
    email: o.email,
    status: o.status,
    reviewNote: o.status === "APPROVED" ? null : o.rejectionReason,
    submittedAt: iso(o.submittedAt),
    approvedAt: iso(o.approvedAt),
    payout: payoutOf(o),
  };
}

async function ownerDto(o: Org): Promise<OrganizationDto> {
  const docs = await orgDocs(o.id);
  return {
    ...baseDto(o),
    documents: docs.map((d) => ({
      id: d.id,
      kind: d.kind as OrganizationDto["documents"][number]["kind"],
      fileName: d.fileName,
      createdAt: d.createdAt.toISOString(),
    })),
    missing: orgMissing(o, docs.length),
  };
}

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name).slice(0, 50).replace(/-$/, "") || "organization";
  for (let i = 0; i < 5; i++) {
    const slug =
      i === 0
        ? base
        : `${base}-${randomToken(3)
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "")}`;
    const [taken] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, slug));
    if (!taken) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

// ---------- Owner (an approved professional) ----------

organizationsRouter.get(
  "/org/application",
  ...requireProfessional,
  ah(async (req, res) => {
    const o = await ownOrg(professionalIdOf(req));
    res.json(o ? await ownerDto(o) : null);
  }),
);

/** Start an organization. Only approved professionals, one organization each. */
organizationsRouter.post(
  "/org/application",
  ...requireProfessional,
  ah(async (req, res) => {
    const professionalId = professionalIdOf(req);
    const { name } = parse(z.object({ name: z.string().trim().min(3).max(120) }), req.body);
    const [p] = await db
      .select({ status: professionals.status, isActive: professionals.isActive })
      .from(professionals)
      .where(eq(professionals.id, professionalId));
    if (!p || p.status !== "APPROVED" || !p.isActive)
      throw conflict(
        "Your own profile must be approved before you can create an organization",
        "PRO_NOT_APPROVED",
      );
    if (await ownOrg(professionalId)) throw conflict("You already have an organization", "ORG_EXISTS");
    const slug = await uniqueSlug(name);
    const o = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(organizations)
        .values({ name, slug, ownerProfessionalId: professionalId })
        .returning();
      await tx
        .insert(organizationStaff)
        .values({ organizationId: created!.id, userId: req.user!.id, role: "OWNER" });
      return created!;
    });
    await audit(req, "organization.create", "organization", o.id);
    res.status(201).json(await ownerDto(o));
  }),
);

/**
 * Save details ("save and continue later"). While it is a draft, being asked for more, or after a refusal,
 * everything can change. Once approved, the name and payout account need the HealConnect team (they were checked).
 */
organizationsRouter.put(
  "/org/application",
  ...requireProfessional,
  ah(async (req, res) => {
    const o = await requireOwnOrg(professionalIdOf(req));
    const input = parse(orgDetailsSchema, req.body);
    const approved = o.status === "APPROVED";
    if (!approved && !EDITABLE.includes(o.status))
      throw conflict("Your organization is being reviewed and cannot be changed now", "ORG_LOCKED");
    if (approved && ((input.name && input.name !== o.name) || input.payout))
      throw conflict("Please contact support to change the name or the payout account", "ORG_LOCKED");
    const set: Partial<typeof organizations.$inferInsert> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.description !== undefined) set.description = input.description;
    if (input.languages !== undefined) set.languages = input.languages;
    if (input.phone !== undefined) set.phone = input.phone;
    if (input.email !== undefined) set.email = input.email;
    if (input.payout) {
      set.payoutMethod = input.payout.method;
      set.payoutAccountName = input.payout.accountName;
      set.payoutAccountNumberMasked = `•••• ${input.payout.accountNumber.slice(-4)}`;
      set.payoutAccountNumberEncrypted = encrypt(input.payout.accountNumber);
      set.payoutBankName = input.payout.method === "BANK" ? (input.payout.bankName ?? null) : null;
    }
    const [saved] = Object.keys(set).length
      ? await db.update(organizations).set(set).where(eq(organizations.id, o.id)).returning()
      : [o];
    await audit(req, "organization.update", "organization", o.id, {
      fields: Object.keys(set).filter((k) => !k.startsWith("payoutAccountNumber")),
    });
    res.json(await ownerDto(saved!));
  }),
);

/** A file that shows the organization is legal (licence, registration or another document). */
organizationsRouter.post(
  "/org/application/documents",
  ...requireProfessional,
  uploadSingle,
  ah(async (req, res) => {
    const o = await requireOwnOrg(professionalIdOf(req));
    const kind = parse(z.enum(ORG_DOCUMENT_KINDS), req.body.kind ?? "ORG_OTHER");
    // A renewed licence can be added after approval; nothing can be added while the review is running
    if (!EDITABLE.includes(o.status) && o.status !== "APPROVED")
      throw conflict("Your organization is being reviewed and cannot be changed now", "ORG_LOCKED");
    const [{ n }] = (await db
      .select({ n: count() })
      .from(documents)
      .where(and(eq(documents.ownerOrganizationId, o.id), isNull(documents.deletedAt)))) as [{ n: number }];
    if (n >= ORG_MAX_DOCUMENTS)
      throw badRequest(`You can keep up to ${ORG_MAX_DOCUMENTS} files`, "DOCUMENT_LIMIT");
    const stored = await storeUpload(req.file, `org/${o.id}`);
    const [doc] = await db
      .insert(documents)
      .values({ ownerOrganizationId: o.id, kind, scanStatus: "CLEAN", ...stored })
      .returning();
    await audit(req, "organization.document_added", "organization", o.id, { kind });
    res.status(201).json({
      id: doc!.id,
      kind,
      fileName: doc!.fileName,
      createdAt: doc!.createdAt.toISOString(),
    });
  }),
);

organizationsRouter.get(
  "/org/application/documents/:id/url",
  ...requireProfessional,
  ah(async (req, res) => {
    const o = await requireOwnOrg(professionalIdOf(req));
    const [d] = await db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, req.params.id!),
          eq(documents.ownerOrganizationId, o.id),
          isNull(documents.deletedAt),
        ),
      );
    if (!d) throw notFound();
    res.json({ url: signedFileUrl(d.storageKey, d.fileName, d.mimeType), expiresInSeconds: 300 });
  }),
);

/** Files can be removed only while the owner is working on the application (not once it was reviewed). */
organizationsRouter.delete(
  "/org/application/documents/:id",
  ...requireProfessional,
  ah(async (req, res) => {
    const o = await requireOwnOrg(professionalIdOf(req));
    if (!EDITABLE.includes(o.status))
      throw conflict("Files cannot be removed now. Add a new file instead.", "ORG_LOCKED");
    const [d] = await db
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, req.params.id!),
          eq(documents.ownerOrganizationId, o.id),
          isNull(documents.deletedAt),
        ),
      );
    if (!d) throw notFound();
    await db.delete(documents).where(eq(documents.id, d.id));
    await getStorage()
      .delete(d.storageKey)
      .catch(() => undefined);
    await audit(req, "organization.document_removed", "organization", o.id, { kind: d.kind });
    res.status(204).end();
  }),
);

/** Send for review. Everything required must be there. */
organizationsRouter.post(
  "/org/application/submit",
  ...requireProfessional,
  ah(async (req, res) => {
    const o = await requireOwnOrg(professionalIdOf(req));
    if (!EDITABLE.includes(o.status))
      throw conflict("This organization was already sent for review", "ORG_LOCKED");
    const docs = await orgDocs(o.id);
    const missing = orgMissing(o, docs.length);
    if (missing.length)
      throw badRequest("Please complete the missing parts first", "ORG_INCOMPLETE", { missing });
    const [saved] = await db.transaction(async (tx) => {
      const rows = await tx
        .update(organizations)
        .set({ status: "PENDING_REVIEW", submittedAt: new Date(), rejectionReason: null })
        .where(eq(organizations.id, o.id))
        .returning();
      await tx
        .insert(organizationVerificationRecords)
        .values({ organizationId: o.id, actorUserId: req.user!.id, decision: "SUBMITTED" });
      return rows;
    });
    await audit(req, "organization.submitted", "organization", o.id);
    res.json(await ownerDto(saved!));
  }),
);

// ---------- Platform admin ----------

const page = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

organizationsRouter.get(
  "/admin/organizations",
  ...requireAdmin,
  ah(async (req, res) => {
    const q = parse(
      page.extend({ status: z.string().optional(), q: z.string().max(100).optional() }),
      req.query,
    );
    const where: SQL[] = [];
    if (q.status) where.push(inArray(organizations.status, q.status.split(",") as Status[]));
    else where.push(sql`${organizations.status} <> 'DRAFT'`); // drafts are the owner's business
    if (q.q) {
      const like = `%${q.q}%`;
      where.push(
        or(ilike(organizations.name, like), ilike(professionals.fullName, like), ilike(users.email, like))!,
      );
    }
    const cond = and(...where);
    const docCount = sql<number>`(SELECT count(*)::int FROM documents d WHERE d.owner_organization_id = ${organizations.id} AND d.deleted_at IS NULL)`;
    const rows = await db
      .select({
        id: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        status: organizations.status,
        ownerName: professionals.fullName,
        ownerEmail: users.email,
        submittedAt: organizations.submittedAt,
        documentCount: docCount,
      })
      .from(organizations)
      .innerJoin(professionals, eq(professionals.id, organizations.ownerProfessionalId))
      .innerJoin(users, eq(users.id, professionals.userId))
      .where(cond)
      // Oldest waiting first in the review queue; otherwise by name
      .orderBy(
        q.status?.includes("PENDING_REVIEW") ? asc(organizations.submittedAt) : asc(organizations.name),
      )
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize);
    const [{ total }] = (await db
      .select({ total: count() })
      .from(organizations)
      .innerJoin(professionals, eq(professionals.id, organizations.ownerProfessionalId))
      .innerJoin(users, eq(users.id, professionals.userId))
      .where(cond)) as [{ total: number }];
    const items: AdminOrganizationRow[] = rows.map((r) => ({ ...r, submittedAt: iso(r.submittedAt) }));
    res.json({ items, total, page: q.page, pageSize: q.pageSize });
  }),
);

organizationsRouter.get(
  "/admin/organizations/:id",
  ...requireAdmin,
  ah(async (req, res) => {
    const [row] = await db
      .select({ o: organizations, p: professionals, email: users.email })
      .from(organizations)
      .innerJoin(professionals, eq(professionals.id, organizations.ownerProfessionalId))
      .innerJoin(users, eq(users.id, professionals.userId))
      .where(eq(organizations.id, req.params.id!));
    if (!row) throw notFound();
    const { o, p } = row;
    const docs = await orgDocs(o.id);
    const history = await db
      .select({
        id: organizationVerificationRecords.id,
        decision: organizationVerificationRecords.decision,
        reason: organizationVerificationRecords.reason,
        createdAt: organizationVerificationRecords.createdAt,
        actorEmail: users.email,
      })
      .from(organizationVerificationRecords)
      .leftJoin(users, eq(users.id, organizationVerificationRecords.actorUserId))
      .where(eq(organizationVerificationRecords.organizationId, o.id))
      .orderBy(desc(organizationVerificationRecords.createdAt));
    await audit(req, "organization.view_application", "organization", o.id);
    const detail: AdminOrganizationDetail = {
      ...baseDto(o),
      // Admins see the reason even after approval (for example the last suspension reason)
      reviewNote: o.rejectionReason,
      owner: { professionalId: p.id, fullName: p.fullName, slug: p.slug, email: row.email, status: p.status },
      documents: docs.map((d) => ({
        id: d.id,
        kind: d.kind as AdminOrganizationDetail["documents"][number]["kind"],
        fileName: d.fileName,
        mimeType: d.mimeType,
        url: signedFileUrl(d.storageKey, d.fileName, d.mimeType),
        createdAt: d.createdAt.toISOString(),
      })),
      history: history.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })),
      upcomingSessions: (await upcomingOrgBookings(o.id)).length,
    };
    res.json(detail);
  }),
);

/**
 * Stage O7: which documents the application suggests sending. HealConnect's admins write the list in
 * Settings; any document is still accepted. Empty until they do.
 */
export const ORG_DOCUMENT_SUGGESTIONS = "org_document_suggestions";
organizationsRouter.get(
  "/org/document-suggestions",
  ...requireProfessional,
  ah(async (_req, res) => {
    res.json({ items: await getSetting<string[]>(ORG_DOCUMENT_SUGGESTIONS, []) });
  }),
);

/** Paid organization sessions that have not started yet. */
async function upcomingOrgBookings(organizationId: string) {
  return db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.organizationId, organizationId),
        eq(bookings.status, "CONFIRMED"),
        gt(bookings.startsAt, new Date()),
      ),
    );
}

/** Which decisions are allowed from which status. */
const DECISIONS = {
  approve: { from: ["PENDING_REVIEW"], status: "APPROVED", record: "APPROVED", event: "org_approved" },
  "request-info": {
    from: ["PENDING_REVIEW"],
    status: "NEEDS_INFO",
    record: "NEEDS_INFO",
    event: "org_needs_info",
  },
  reject: {
    from: ["PENDING_REVIEW", "NEEDS_INFO"],
    status: "REJECTED",
    record: "REJECTED",
    event: "org_rejected",
  },
  suspend: { from: ["APPROVED"], status: "SUSPENDED", record: "SUSPENDED", event: "org_suspended" },
  reactivate: { from: ["SUSPENDED"], status: "APPROVED", record: "REACTIVATED", event: "org_reactivated" },
} as const;

organizationsRouter.post(
  "/admin/organizations/:id/:decision(approve|request-info|reject|suspend|reactivate)",
  ...requireAdmin,
  ah(async (req, res) => {
    const { reason, cancelUpcoming } = parse(
      z.object({
        reason: z.string().trim().max(1000).optional(),
        cancelUpcoming: z.boolean().default(false),
      }),
      req.body,
    );
    const decision = req.params.decision as keyof typeof DECISIONS;
    const d = DECISIONS[decision];
    const [o] = await db.select().from(organizations).where(eq(organizations.id, req.params.id!));
    if (!o) throw notFound();
    if (!(d.from as readonly Status[]).includes(o.status))
      throw conflict("This decision does not apply to the organization's current status", "INVALID_STATUS");
    // The owner is told why: a reason is needed when refusing, asking or suspending
    if ((decision === "reject" || decision === "request-info" || decision === "suspend") && !reason)
      throw badRequest("Please write a reason for the organization", "REASON_REQUIRED");
    await db.transaction(async (tx) => {
      await tx
        .update(organizations)
        .set({
          status: d.status,
          rejectionReason: decision === "approve" || decision === "reactivate" ? null : (reason ?? null),
          ...(decision === "approve" ? { approvedAt: o.approvedAt ?? new Date() } : {}),
          // A suspended organization is hidden until reactivated (going live again is its own step)
          ...(decision === "suspend" ? { isLive: false } : {}),
        })
        .where(eq(organizations.id, o.id));
      await tx.insert(organizationVerificationRecords).values({
        organizationId: o.id,
        actorUserId: req.user!.id,
        decision: d.record,
        reason: reason ?? null,
      });
    });
    await audit(req, `organization.${decision}`, "organization", o.id, { reason });
    const [owner] = await db
      .select({ userId: professionals.userId })
      .from(professionals)
      .where(eq(professionals.id, o.ownerProfessionalId));
    if (owner) await notify(owner.userId, d.event, {}, "/pro/organization");
    // Stage O7: suspended, booked sessions still happen unless the admin cancels them (full refund to clients)
    let cancelled = 0;
    if (decision === "suspend" && cancelUpcoming) {
      for (const b of await upcomingOrgBookings(o.id)) {
        await cancelBooking(b.id, req.user!.id, "ADMIN", "The organization was suspended").catch(
          () => undefined,
        );
        cancelled++;
      }
      await audit(req, "organization.suspend_cancelled_sessions", "organization", o.id, { cancelled });
    }
    // A plan picked before approval: the first invoice is made now
    if (decision === "approve") await onOrgApproved(o.id);
    res.json({ ok: true, status: d.status, cancelled });
  }),
);
