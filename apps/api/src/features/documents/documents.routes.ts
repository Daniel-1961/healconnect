// Health documents (FR-19, Prompt 15): upload (PDF/photo, 10 MB, virus scan, encrypted), per-document permission
// for each professional (revocable any time), signed URLs that expire in 5 minutes, audit log on every professional view.
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  bookings,
  documentPermissions,
  documents,
  facilityProfessionals,
  partnerFacilities,
  professionals,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { badRequest, notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import {
  clientIdOf,
  professionalIdOf,
  requireAuth,
  requireClient,
  requireProfessional,
} from "../../middleware/auth";
import { getStorage, signedFileUrl } from "../../providers/storage";
import { storeUpload, uploadSingle } from "./upload";

export const documentsRouter = Router();

const CLIENT_KINDS = ["DIAGNOSIS", "PRESCRIPTION", "LAB_RESULT", "OTHER"] as const;

documentsRouter.post(
  "/documents",
  requireClient,
  uploadSingle,
  ah(async (req, res) => {
    const kind = parse(z.enum(CLIENT_KINDS), req.body.kind ?? "OTHER");
    const clientId = clientIdOf(req);
    const existing = await db
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.ownerClientId, clientId), isNull(documents.deletedAt)));
    if (existing.length >= 50) throw badRequest("You can keep up to 50 documents", "DOCUMENT_LIMIT");
    const stored = await storeUpload(req.file, `client/${clientId}`);
    const [doc] = await db
      .insert(documents)
      .values({ ownerClientId: clientId, kind, scanStatus: "CLEAN", ...stored })
      .returning();
    res.status(201).json({
      id: doc!.id,
      kind: doc!.kind,
      fileName: doc!.fileName,
      sizeBytes: doc!.sizeBytes,
      createdAt: doc!.createdAt,
      sharedWith: [],
    });
  }),
);

documentsRouter.get(
  "/documents",
  requireClient,
  ah(async (req, res) => {
    const clientId = clientIdOf(req);
    const docs = await db
      .select()
      .from(documents)
      .where(and(eq(documents.ownerClientId, clientId), isNull(documents.deletedAt)))
      .orderBy(desc(documents.createdAt));
    const perms = docs.length
      ? await db
          .select({
            documentId: documentPermissions.documentId,
            professionalId: documentPermissions.professionalId,
            fullName: professionals.fullName,
            title: professionals.title,
          })
          .from(documentPermissions)
          .innerJoin(professionals, eq(professionals.id, documentPermissions.professionalId))
          .where(
            and(
              inArray(
                documentPermissions.documentId,
                docs.map((d) => d.id),
              ),
              isNull(documentPermissions.revokedAt),
            ),
          )
      : [];
    // Professionals this client can share with: anyone they have booked
    const pros = await db
      .selectDistinct({ id: professionals.id, fullName: professionals.fullName, title: professionals.title })
      .from(bookings)
      .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
      .where(
        and(
          eq(bookings.clientId, clientId),
          inArray(bookings.status, ["PENDING_ACCEPT", "CONFIRMED", "COMPLETED"]),
        ),
      );
    // ?with=<id>: an international partner professional the client wants a second opinion from
    const withId =
      typeof req.query.with === "string" && /^[0-9a-f-]{36}$/.test(req.query.with) ? req.query.with : null;
    if (withId && !pros.some((p) => p.id === withId) && (await isInternationalPartner(withId))) {
      const [extra] = await db
        .select({ id: professionals.id, fullName: professionals.fullName, title: professionals.title })
        .from(professionals)
        .where(eq(professionals.id, withId));
      if (extra) pros.push(extra);
    }
    res.json({
      documents: docs.map((d) => ({
        id: d.id,
        kind: d.kind,
        fileName: d.fileName,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt,
        sharedWith: perms
          .filter((p) => p.documentId === d.id)
          .map((p) => ({ id: p.professionalId, name: [p.title, p.fullName].filter(Boolean).join(" ") })),
      })),
      professionals: pros.map((p) => ({ id: p.id, name: [p.title, p.fullName].filter(Boolean).join(" ") })),
    });
  }),
);

/** Staff of an active international partner hospital can receive documents for a second opinion (FR-23). */
async function isInternationalPartner(professionalId: string) {
  const [row] = await db
    .select({ id: partnerFacilities.id })
    .from(facilityProfessionals)
    .innerJoin(partnerFacilities, eq(partnerFacilities.id, facilityProfessionals.facilityId))
    .innerJoin(professionals, eq(professionals.id, facilityProfessionals.professionalId))
    .where(
      and(
        eq(facilityProfessionals.professionalId, professionalId),
        eq(partnerFacilities.isInternational, true),
        eq(partnerFacilities.isActive, true),
        eq(professionals.status, "APPROVED"),
      ),
    )
    .limit(1);
  return !!row;
}

async function ownDoc(clientId: string, id: string) {
  const [d] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), eq(documents.ownerClientId, clientId), isNull(documents.deletedAt)));
  if (!d) throw notFound();
  return d;
}

documentsRouter.put(
  "/documents/:id/share/:professionalId",
  requireClient,
  ah(async (req, res) => {
    const clientId = clientIdOf(req);
    const d = await ownDoc(clientId, req.params.id!);
    const [booked] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(
        and(
          eq(bookings.clientId, clientId),
          eq(bookings.professionalId, req.params.professionalId!),
          inArray(bookings.status, ["PENDING_ACCEPT", "CONFIRMED", "COMPLETED"]),
        ),
      )
      .limit(1);
    if (!booked && !(await isInternationalPartner(req.params.professionalId!)))
      throw badRequest("You can share documents with professionals you have booked", "NOT_BOOKED");
    await db
      .insert(documentPermissions)
      .values({ documentId: d.id, professionalId: req.params.professionalId! })
      .onConflictDoUpdate({
        target: [documentPermissions.documentId, documentPermissions.professionalId],
        set: { revokedAt: null, grantedAt: new Date() },
      });
    await audit(req, "document.share", "document", d.id, { professionalId: req.params.professionalId });
    res.status(204).end();
  }),
);

documentsRouter.delete(
  "/documents/:id/share/:professionalId",
  requireClient,
  ah(async (req, res) => {
    const d = await ownDoc(clientIdOf(req), req.params.id!);
    await db
      .update(documentPermissions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(documentPermissions.documentId, d.id),
          eq(documentPermissions.professionalId, req.params.professionalId!),
        ),
      );
    await audit(req, "document.unshare", "document", d.id, { professionalId: req.params.professionalId });
    res.status(204).end();
  }),
);

documentsRouter.delete(
  "/documents/:id",
  requireClient,
  ah(async (req, res) => {
    const d = await ownDoc(clientIdOf(req), req.params.id!);
    await getStorage()
      .delete(d.storageKey)
      .catch(() => undefined);
    await db.update(documents).set({ deletedAt: new Date() }).where(eq(documents.id, d.id));
    await db
      .update(documentPermissions)
      .set({ revokedAt: new Date() })
      .where(eq(documentPermissions.documentId, d.id));
    res.status(204).end();
  }),
);

/** Signed link (5 minutes). Owner, or a professional with an active permission. Professional views are audited. */
documentsRouter.get(
  "/documents/:id/url",
  requireAuth,
  ah(async (req, res) => {
    const [d] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.id, req.params.id!), isNull(documents.deletedAt)));
    if (!d || !d.ownerClientId) throw notFound();
    const isOwner = req.user!.clientId === d.ownerClientId;
    let allowed = isOwner;
    if (!isOwner && req.user!.professionalId) {
      const [perm] = await db
        .select()
        .from(documentPermissions)
        .where(
          and(
            eq(documentPermissions.documentId, d.id),
            eq(documentPermissions.professionalId, req.user!.professionalId),
            isNull(documentPermissions.revokedAt),
          ),
        );
      allowed = !!perm;
    }
    if (!allowed) throw notFound();
    if (!isOwner) await audit(req, "client_file.view", "document", d.id, { clientId: d.ownerClientId });
    res.json({ url: signedFileUrl(d.storageKey, d.fileName, d.mimeType), expiresInSeconds: 300 });
  }),
);

/** Documents a client shared with this professional (shown on the booking / in the session). */
documentsRouter.get(
  "/pro/clients/:clientId/documents",
  requireProfessional,
  ah(async (req, res) => {
    const professionalId = professionalIdOf(req);
    const rows = await db
      .select({
        id: documents.id,
        kind: documents.kind,
        fileName: documents.fileName,
        createdAt: documents.createdAt,
      })
      .from(documentPermissions)
      .innerJoin(documents, eq(documents.id, documentPermissions.documentId))
      .where(
        and(
          eq(documentPermissions.professionalId, professionalId),
          eq(documents.ownerClientId, req.params.clientId!),
          isNull(documentPermissions.revokedAt),
          isNull(documents.deletedAt),
        ),
      )
      .orderBy(desc(documents.createdAt));
    res.json(rows);
  }),
);
