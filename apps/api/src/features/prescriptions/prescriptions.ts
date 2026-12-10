// Digital prescriptions (FR-20, Prompt 15). Psychiatrists only. Behind FEATURE_PRESCRIPTIONS until the
// Ministry of Health telemedicine license is confirmed (SRS 9). Cannot be edited after issue; only cancelled
// with a reason. PDF includes doctor name, license number, date and a QR code linking to a public check page.
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { and, desc, eq } from "drizzle-orm";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { config } from "../../config";
import { db } from "../../db";
import { bookings, clients, licenses, prescriptions, professionals, sessions } from "../../db/schema";
import { decrypt, encrypt } from "../../lib/crypto";
import { AppError, badRequest, forbidden, notFound } from "../../lib/errors";
import { getStorage, newStorageKey } from "../../providers/storage";
import { notify } from "../notifications/notify";

const require = createRequire(import.meta.url);
const FONT_LATIN = require.resolve("@fontsource/inter/files/inter-latin-400-normal.woff");
const FONT_LATIN_BOLD = require.resolve("@fontsource/inter/files/inter-latin-700-normal.woff");
const FONT_ETHIOPIC =
  require.resolve("@fontsource/noto-sans-ethiopic/files/noto-sans-ethiopic-ethiopic-400-normal.woff");

export interface RxItem {
  medicine: string;
  dose: string;
  frequency: string;
  durationDays: number;
}

function assertEnabled() {
  if (!config.FEATURE_PRESCRIPTIONS)
    throw new AppError(403, "FEATURE_DISABLED", "Digital prescriptions are not available yet");
}

const hasEthiopic = (s: string) => /[ሀ-᎟]/.test(s);

export async function renderPdf(rx: {
  verificationCode: string;
  issuedAt: Date;
  doctorName: string;
  licenseNumber: string;
  patientName: string;
  items: RxItem[];
  notes?: string | null;
}): Promise<Buffer> {
  const qr = await QRCode.toBuffer(`${config.WEB_URL}/verify/rx/${rx.verificationCode}`, {
    margin: 1,
    width: 240,
  });
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A5",
      margin: 36,
      info: { Title: "HealConnect prescription", Author: rx.doctorName },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.registerFont("latin", FONT_LATIN);
    doc.registerFont("bold", FONT_LATIN_BOLD);
    doc.registerFont("ethiopic", FONT_ETHIOPIC);
    // Mixed Amharic/English text: switch font per run so both scripts render (no empty boxes).
    const text = (s: string, opts?: PDFKit.Mixins.TextOptions) => {
      const runs = s.match(
        /[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]+(?:[\s\d.,:;!?()-]*[\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]+)*|[^\u1200-\u139F\u2D80-\u2DDF\uAB00-\uAB2F]+/g,
      ) ?? [s];
      runs.forEach((r, i) =>
        doc.font(hasEthiopic(r) ? "ethiopic" : "latin").text(r, { ...opts, continued: i < runs.length - 1 }),
      );
    };

    doc.fillColor("#0F2A44").font("bold").fontSize(16).text("HealConnect");
    doc.font("latin").fontSize(9).fillColor("#5B6770").text("Prescription  ·  ", { continued: true });
    doc.font("ethiopic").text("የመድኃኒት ማዘዣ");
    doc.moveDown(0.8);
    doc.fillColor("#0F2A44").fontSize(10);
    doc.font("bold").text("Prescriber: ", { continued: true }).font("latin").text(rx.doctorName);
    doc.font("bold").text("License no.: ", { continued: true }).font("latin").text(rx.licenseNumber);
    doc
      .font("bold")
      .text("Date: ", { continued: true })
      .font("latin")
      .text(
        rx.issuedAt.toLocaleDateString("en-GB", {
          timeZone: "Africa/Addis_Ababa",
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
      );
    doc.font("bold").text("Patient: ", { continued: true });
    text(rx.patientName);
    doc.moveDown(0.8);
    doc.moveTo(36, doc.y).lineTo(384, doc.y).strokeColor("#DDE6E8").stroke();
    doc.moveDown(0.6);
    rx.items.forEach((it, i) => {
      doc
        .font("bold")
        .fontSize(11)
        .fillColor("#0F2A44")
        .text(`${i + 1}. ${it.medicine}`);
      doc
        .font("latin")
        .fontSize(10)
        .fillColor("#333")
        .text(`${it.dose} · ${it.frequency} · ${it.durationDays} days`, { indent: 14 });
      doc.moveDown(0.4);
    });
    if (rx.notes) {
      doc.moveDown(0.4).font("bold").fontSize(10).fillColor("#0F2A44").text("Notes");
      text(rx.notes, { width: 340 });
    }
    const y = Math.max(doc.y + 16, 420);
    doc.image(qr, 36, y, { width: 90 });
    doc
      .font("latin")
      .fontSize(8)
      .fillColor("#5B6770")
      .text(
        `Check this prescription:\n${config.WEB_URL}/verify/rx/${rx.verificationCode}\nCode: ${rx.verificationCode}`,
        136,
        y + 14,
        { width: 240 },
      );
    doc.end();
  });
}

export async function issuePrescription(
  professionalId: string,
  input: { sessionId: string; items: RxItem[]; notes?: string },
) {
  assertEnabled();
  const [row] = await db
    .select({ session: sessions, booking: bookings, pro: professionals, client: clients })
    .from(sessions)
    .innerJoin(bookings, eq(bookings.id, sessions.bookingId))
    .innerJoin(professionals, eq(professionals.id, bookings.professionalId))
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .where(eq(sessions.id, input.sessionId));
  if (!row || row.booking.professionalId !== professionalId)
    throw notFound("Session not found", "SESSION_NOT_FOUND");
  if (row.pro.type !== "PSYCHIATRIST" || row.pro.status !== "APPROVED")
    throw forbidden("Only psychiatrists can issue prescriptions", "NOT_PSYCHIATRIST");
  if (!["CONFIRMED", "COMPLETED"].includes(row.booking.status) || row.booking.startsAt > new Date()) {
    throw badRequest("A prescription can be issued after the session has started", "SESSION_NOT_STARTED");
  }
  const [lic] = await db
    .select()
    .from(licenses)
    .where(eq(licenses.professionalId, professionalId))
    .orderBy(desc(licenses.createdAt))
    .limit(1);
  if (!lic?.verifiedAt) throw forbidden("Your license must be verified first", "LICENSE_NOT_VERIFIED");

  const verificationCode = crypto
    .randomBytes(6)
    .toString("base64url")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "X")
    .slice(0, 10);
  const issuedAt = new Date();
  // A prescription needs the patient's name: use the real name if the client gave one, otherwise the nickname.
  const patientName = row.client.fullName ?? row.client.nickname;
  const doctorName = [row.pro.title, row.pro.fullName].filter(Boolean).join(" ");
  const pdf = await renderPdf({
    verificationCode,
    issuedAt,
    doctorName,
    licenseNumber: lic.number,
    patientName,
    items: input.items,
    notes: input.notes,
  });
  const pdfKey = newStorageKey(`rx/${row.client.id}`);
  await getStorage().put(pdfKey, pdf);
  const [rx] = await db
    .insert(prescriptions)
    .values({
      sessionId: row.session.id,
      professionalId,
      clientId: row.client.id,
      itemsEncrypted: encrypt(JSON.stringify(input.items)),
      notesEncrypted: input.notes ? encrypt(input.notes) : null,
      verificationCode,
      pdfKey,
      licenseNumber: lic.number,
      issuedAt,
    })
    .returning();
  await notify(row.client.userId, "prescription_ready", {}, "/documents");
  return rx!;
}

export async function cancelPrescription(professionalId: string, id: string, reason: string) {
  const [rx] = await db
    .select()
    .from(prescriptions)
    .where(and(eq(prescriptions.id, id), eq(prescriptions.professionalId, professionalId)));
  if (!rx) throw notFound();
  if (rx.status === "CANCELLED") throw badRequest("Already cancelled", "ALREADY_CANCELLED");
  await db
    .update(prescriptions)
    .set({ status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason })
    .where(eq(prescriptions.id, rx.id));
}

export function toRxDto(rx: typeof prescriptions.$inferSelect, extra: { doctorName: string }) {
  return {
    id: rx.id,
    status: rx.status,
    issuedAt: rx.issuedAt,
    cancelledAt: rx.cancelledAt,
    cancelReason: rx.cancelReason,
    verificationCode: rx.verificationCode,
    doctorName: extra.doctorName,
    licenseNumber: rx.licenseNumber,
    items: JSON.parse(decrypt(rx.itemsEncrypted)) as RxItem[],
    notes: rx.notesEncrypted ? decrypt(rx.notesEncrypted) : null,
  };
}
