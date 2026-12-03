import { prescriptionSchema } from "@healconnect/shared";
import { and, desc, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { config } from "../../config";
import { db } from "../../db";
import { prescriptions, professionals, sessions } from "../../db/schema";
import { audit } from "../../lib/audit";
import { notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import {
  clientIdOf,
  professionalIdOf,
  requireAuth,
  requireClient,
  requireProfessional,
} from "../../middleware/auth";
import { signedFileUrl } from "../../providers/storage";
import { cancelPrescription, issuePrescription, toRxDto } from "./prescriptions";

export const prescriptionsRouter = Router();

prescriptionsRouter.get("/features", (_req, res) => {
  res.json({ prescriptions: config.FEATURE_PRESCRIPTIONS });
});

prescriptionsRouter.post(
  "/prescriptions",
  requireProfessional,
  ah(async (req, res) => {
    const input = parse(prescriptionSchema, req.body);
    const rx = await issuePrescription(professionalIdOf(req), input);
    await audit(req, "prescription.issue", "prescription", rx.id);
    res.status(201).json({ id: rx.id, verificationCode: rx.verificationCode });
  }),
);

prescriptionsRouter.post(
  "/prescriptions/:id/cancel",
  requireProfessional,
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(300) }), req.body);
    await cancelPrescription(professionalIdOf(req), req.params.id!, reason);
    await audit(req, "prescription.cancel", "prescription", req.params.id, { reason });
    res.json({ ok: true });
  }),
);

/** Edits are not allowed after issue (Prompt 15). */
prescriptionsRouter.put("/prescriptions/:id", requireAuth, (_req, res) => {
  res
    .status(405)
    .json({
      error: {
        code: "NOT_EDITABLE",
        message: "Prescriptions cannot be edited. Cancel it and issue a new one.",
      },
    });
});

prescriptionsRouter.get(
  "/prescriptions",
  requireClient,
  ah(async (req, res) => {
    const rows = await db
      .select({ rx: prescriptions, title: professionals.title, fullName: professionals.fullName })
      .from(prescriptions)
      .innerJoin(professionals, eq(professionals.id, prescriptions.professionalId))
      .where(eq(prescriptions.clientId, clientIdOf(req)))
      .orderBy(desc(prescriptions.issuedAt));
    res.json(rows.map((r) => toRxDto(r.rx, { doctorName: [r.title, r.fullName].filter(Boolean).join(" ") })));
  }),
);

prescriptionsRouter.get(
  "/pro/sessions/:sessionId/prescriptions",
  requireProfessional,
  ah(async (req, res) => {
    const rows = await db
      .select({ rx: prescriptions })
      .from(prescriptions)
      .innerJoin(sessions, eq(sessions.id, prescriptions.sessionId))
      .where(
        and(
          eq(prescriptions.sessionId, req.params.sessionId!),
          eq(prescriptions.professionalId, professionalIdOf(req)),
        ),
      );
    res.json(rows.map((r) => toRxDto(r.rx, { doctorName: "" })));
  }),
);

prescriptionsRouter.get(
  "/prescriptions/:id/pdf",
  requireAuth,
  ah(async (req, res) => {
    const [rx] = await db.select().from(prescriptions).where(eq(prescriptions.id, req.params.id!));
    if (!rx || !rx.pdfKey) throw notFound();
    const allowed = rx.clientId === req.user!.clientId || rx.professionalId === req.user!.professionalId;
    if (!allowed) throw notFound();
    res.json({ url: signedFileUrl(rx.pdfKey, `prescription-${rx.verificationCode}.pdf`, "application/pdf") });
  }),
);

/** Public check page for pharmacists: shows validity, prescriber and medicines. No patient name. */
prescriptionsRouter.get(
  "/verify/prescriptions/:code",
  ah(async (req, res) => {
    const [row] = await db
      .select({ rx: prescriptions, title: professionals.title, fullName: professionals.fullName })
      .from(prescriptions)
      .innerJoin(professionals, eq(professionals.id, prescriptions.professionalId))
      .where(eq(prescriptions.verificationCode, req.params.code!.toUpperCase()));
    if (!row) {
      res.status(404).json({ valid: false });
      return;
    }
    const dto = toRxDto(row.rx, { doctorName: [row.title, row.fullName].filter(Boolean).join(" ") });
    res.setHeader("Cache-Control", "no-store");
    res.json({
      valid: dto.status === "ISSUED",
      status: dto.status,
      issuedAt: dto.issuedAt,
      doctorName: dto.doctorName,
      licenseNumber: dto.licenseNumber,
      items: dto.items,
      cancelReason: dto.cancelReason,
    });
  }),
);
