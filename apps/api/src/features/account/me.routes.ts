// /me routes: profile, language, family members, favorites, notification settings, 2FA, data export, deletion.
// FR-12 (client accounts), FR-16 (anonymity, delete data), Ethiopia PDPP (export and deletion).
import { UI_LOCALES, clientProfileSchema, familyMemberSchema } from "@healconnect/shared";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db } from "../../db";
import {
  bookings,
  clients,
  documentPermissions,
  documents,
  familyMembers,
  favoriteProfessionals,
  matchingAnswers,
  notificationPreferences,
  paymentTransactions,
  professionals,
  pushTokens,
  reviews,
  selfCheckResults,
  sessionMessages,
  sponsorshipApplications,
  supportMessages,
  supportTickets,
  users,
} from "../../db/schema";
import { audit } from "../../lib/audit";
import { decryptText, encryptText } from "../../lib/crypto";
import { badRequest, conflict, notFound, unauthorized } from "../../lib/errors";
import { getCancellationPolicy } from "../../lib/settings";
import { ah, parse } from "../../lib/validate";
import { clientIdOf, requireAuth, requireClient } from "../../middleware/auth";
import { checkTotp, encryptTotpSecret, getMe, newTotpSecret, revokeAllForUser } from "../auth/auth.service";
import { getStorage } from "../../providers/storage";
import { ACTIVE_STATUSES, cancelBooking } from "../booking/booking.service";
import { refundPercent } from "../booking/policy";
import { localeOf } from "../../lib/locale";
import { computeNextAvailable, loadCards } from "../discovery/discovery.service";

export const meRouter = Router();
meRouter.use("/me", requireAuth);

meRouter.get(
  "/me",
  ah(async (req, res) => {
    res.json(await getMe(req.user!.id));
  }),
);

meRouter.patch(
  "/me/language",
  ah(async (req, res) => {
    const { language } = parse(z.object({ language: z.enum(UI_LOCALES) }), req.body);
    await db.update(users).set({ language }).where(eq(users.id, req.user!.id));
    res.json({ language });
  }),
);

meRouter.put(
  "/me/client",
  requireClient,
  ah(async (req, res) => {
    const input = parse(clientProfileSchema, req.body);
    const clientId = clientIdOf(req);
    await db
      .update(clients)
      .set({
        nickname: input.nickname,
        fullName: input.fullName || null,
        isAnonymous: input.isAnonymous,
        city: input.city || null,
        ...(input.timezone ? { timezone: input.timezone } : {}),
        ...(input.shareRealNameByDefault !== undefined
          ? { shareRealNameByDefault: input.shareRealNameByDefault }
          : {}),
      })
      .where(eq(clients.id, clientId));
    await db.update(users).set({ language: input.language }).where(eq(users.id, req.user!.id));
    res.json(await getMe(req.user!.id));
  }),
);

// ---------- Family members ----------
meRouter.get(
  "/me/family",
  requireClient,
  ah(async (req, res) => {
    res.json(
      familyOut(
        await db
          .select()
          .from(familyMembers)
          .where(eq(familyMembers.clientId, clientIdOf(req)))
          .orderBy(familyMembers.createdAt),
      ),
    );
  }),
);

/** Family notes may hold health details: encrypted at rest, decrypted only for the owner (Prompt 24). */
const familyOut = (rows: (typeof familyMembers.$inferSelect)[]) =>
  rows.map((r) => ({ ...r, notes: decryptText(r.notes) }));

meRouter.post(
  "/me/family",
  requireClient,
  ah(async (req, res) => {
    const input = parse(familyMemberSchema, req.body);
    const clientId = clientIdOf(req);
    const existing = await db
      .select({ id: familyMembers.id })
      .from(familyMembers)
      .where(eq(familyMembers.clientId, clientId));
    if (existing.length >= 10) throw badRequest("You can add up to 10 family members", "FAMILY_LIMIT");
    const [row] = await db
      .insert(familyMembers)
      .values({ ...input, notes: encryptText(input.notes), clientId })
      .returning();
    res.status(201).json(familyOut([row!])[0]);
  }),
);

meRouter.put(
  "/me/family/:id",
  requireClient,
  ah(async (req, res) => {
    const input = parse(familyMemberSchema, req.body);
    const [row] = await db
      .update(familyMembers)
      .set({ ...input, notes: encryptText(input.notes) })
      .where(and(eq(familyMembers.id, req.params.id!), eq(familyMembers.clientId, clientIdOf(req))))
      .returning();
    if (!row) throw notFound();
    res.json(familyOut([row])[0]);
  }),
);

meRouter.delete(
  "/me/family/:id",
  requireClient,
  ah(async (req, res) => {
    const [row] = await db
      .delete(familyMembers)
      .where(and(eq(familyMembers.id, req.params.id!), eq(familyMembers.clientId, clientIdOf(req))))
      .returning();
    if (!row) throw notFound();
    res.status(204).end();
  }),
);

// ---------- Favorites (FR-12) ----------
meRouter.get(
  "/me/favorites",
  requireClient,
  ah(async (req, res) => {
    // Same card data as search (WEB-22), newest saved first; only profiles that are still public
    const rows = await db
      .select({ id: professionals.id })
      .from(favoriteProfessionals)
      .innerJoin(professionals, eq(professionals.id, favoriteProfessionals.professionalId))
      .where(
        and(
          eq(favoriteProfessionals.clientId, clientIdOf(req)),
          eq(professionals.status, "APPROVED"),
          eq(professionals.isActive, true),
        ),
      )
      .orderBy(desc(favoriteProfessionals.createdAt));
    const ids = rows.map((r) => r.id);
    res.json(await loadCards(ids, localeOf(req), await computeNextAvailable(ids, new Date())));
  }),
);
meRouter.put(
  "/me/favorites/:professionalId",
  requireClient,
  ah(async (req, res) => {
    await db
      .insert(favoriteProfessionals)
      .values({ clientId: clientIdOf(req), professionalId: req.params.professionalId! })
      .onConflictDoNothing();
    res.status(204).end();
  }),
);
meRouter.delete(
  "/me/favorites/:professionalId",
  requireClient,
  ah(async (req, res) => {
    await db
      .delete(favoriteProfessionals)
      .where(
        and(
          eq(favoriteProfessionals.clientId, clientIdOf(req)),
          eq(favoriteProfessionals.professionalId, req.params.professionalId!),
        ),
      );
    res.status(204).end();
  }),
);

// ---------- Notification settings (FR-22) ----------
const prefsSchema = z.object({
  sms: z.boolean(),
  email: z.boolean(),
  push: z.boolean(),
  quietStart: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
  quietEnd: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
});
meRouter.get(
  "/me/notification-settings",
  ah(async (req, res) => {
    const [row] = await db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, req.user!.id));
    res.json(row ?? { sms: true, email: true, push: true, quietStart: null, quietEnd: null });
  }),
);
meRouter.put(
  "/me/notification-settings",
  ah(async (req, res) => {
    const input = parse(prefsSchema, req.body);
    const values = {
      userId: req.user!.id,
      ...input,
      quietStart: input.quietStart ?? null,
      quietEnd: input.quietEnd ?? null,
    };
    await db
      .insert(notificationPreferences)
      .values(values)
      .onConflictDoUpdate({ target: notificationPreferences.userId, set: values });
    res.json(values);
  }),
);

meRouter.post(
  "/me/push-tokens",
  ah(async (req, res) => {
    const { token, platform } = parse(
      z.object({ token: z.string().min(10).max(300), platform: z.enum(["expo", "web"]) }),
      req.body,
    );
    await db
      .insert(pushTokens)
      .values({ userId: req.user!.id, token, platform })
      .onConflictDoUpdate({ target: pushTokens.token, set: { userId: req.user!.id } });
    res.status(204).end();
  }),
);

// ---------- 2FA for logged-in users (professionals, admins changing device) ----------
meRouter.post(
  "/me/2fa/setup",
  ah(async (req, res) => {
    const [user] = await db.select().from(users).where(eq(users.id, req.user!.id));
    if (!user) throw unauthorized();
    if (user.twoFactorEnabled) throw badRequest("Two-step login is already on", "TWO_FACTOR_ALREADY_ON");
    const { secret, otpauthUrl, qr } = await newTotpSecret(user.email ?? user.id);
    await db
      .update(users)
      .set({ twoFactorSecretEncrypted: encryptTotpSecret(secret) })
      .where(eq(users.id, user.id));
    res.json({ secret, otpauthUrl, qr });
  }),
);
meRouter.post(
  "/me/2fa/enable",
  ah(async (req, res) => {
    const { totp } = parse(z.object({ totp: z.string().regex(/^\d{6}$/) }), req.body);
    const [user] = await db.select().from(users).where(eq(users.id, req.user!.id));
    if (!user || !checkTotp(user.twoFactorSecretEncrypted, totp))
      throw badRequest("The code is not correct", "TOTP_INVALID");
    await db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, user.id));
    await audit(req, "auth.2fa_enabled", "user", user.id);
    res.json({ twoFactorEnabled: true });
  }),
);

// ---------- Data export (PDPP) ----------
meRouter.get(
  "/me/export",
  requireClient,
  ah(async (req, res) => {
    const clientId = clientIdOf(req);
    const me = await getMe(req.user!.id);
    const [family, myBookings, payments, myReviews, docs, answers, checks, tickets, sponsorships] =
      await Promise.all([
        db.select().from(familyMembers).where(eq(familyMembers.clientId, clientId)),
        db.select().from(bookings).where(eq(bookings.clientId, clientId)).orderBy(desc(bookings.startsAt)),
        db
          .select({
            reference: paymentTransactions.reference,
            amount: paymentTransactions.amount,
            currency: paymentTransactions.currency,
            status: paymentTransactions.status,
            createdAt: paymentTransactions.createdAt,
          })
          .from(paymentTransactions)
          .where(eq(paymentTransactions.clientId, clientId)),
        db.select().from(reviews).where(eq(reviews.clientId, clientId)),
        db
          .select({
            id: documents.id,
            fileName: documents.fileName,
            kind: documents.kind,
            createdAt: documents.createdAt,
          })
          .from(documents)
          .where(eq(documents.ownerClientId, clientId)),
        db.select().from(matchingAnswers).where(eq(matchingAnswers.clientId, clientId)),
        db.select().from(selfCheckResults).where(eq(selfCheckResults.clientId, clientId)),
        db
          .select({
            id: supportTickets.id,
            subject: supportTickets.subject,
            status: supportTickets.status,
            createdAt: supportTickets.createdAt,
            body: supportMessages.body,
            isInternal: supportMessages.isInternal,
            messageAt: supportMessages.createdAt,
          })
          .from(supportTickets)
          .leftJoin(supportMessages, eq(supportMessages.ticketId, supportTickets.id))
          .where(eq(supportTickets.clientId, clientId)),
        db
          .select({
            id: sponsorshipApplications.id,
            reason: sponsorshipApplications.reason,
            status: sponsorshipApplications.status,
            sessionsUsed: sponsorshipApplications.sessionsUsed,
            createdAt: sponsorshipApplications.createdAt,
          })
          .from(sponsorshipApplications)
          .where(eq(sponsorshipApplications.clientId, clientId)),
      ]);
    await audit(req, "client.data_export", "client", clientId);
    res.setHeader("Content-Disposition", 'attachment; filename="healconnect-my-data.json"');
    res.json({
      exportedAt: new Date().toISOString(),
      account: me,
      familyMembers: familyOut(family),
      bookings: myBookings.map((b) => ({ ...b, clientNote: decryptText(b.clientNote) })),
      payments,
      reviews: myReviews,
      documents: docs,
      matchingAnswers: answers,
      selfChecks: checks,
      // Internal staff notes are not personal data shared by the client; only the client's own conversation is exported
      supportMessages: tickets
        .filter((t) => !t.isInternal)
        .map((t) => ({
          ticketId: t.id,
          subject: t.subject,
          status: t.status,
          message: decryptText(t.body),
          at: t.messageAt,
        })),
      sponsorshipRequests: sponsorships.map((x) => ({ ...x, reason: decryptText(x.reason) })),
    });
  }),
);

// ---------- Account deletion (FR-16, PDPP) ----------
// Personal data is erased. Booking and payment rows are kept without personal data because
// accounting law requires financial records; they are linked to an anonymized client only.
meRouter.delete(
  "/me",
  requireClient,
  ah(async (req, res) => {
    const clientId = clientIdOf(req);
    const userId = req.user!.id;
    // SAF-12: upcoming sessions are never left on a professional's calendar. The client first sees them
    // and the refund for each, then confirms with ?cancelUpcoming=true (normal refund rules apply).
    const { cancelUpcoming } = parse(
      z.object({ cancelUpcoming: z.enum(["true", "false"]).optional() }),
      req.query,
    );
    const upcoming = await db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.clientId, clientId),
          inArray(bookings.status, [...ACTIVE_STATUSES]),
          gt(bookings.startsAt, new Date()),
        ),
      );
    if (upcoming.length && cancelUpcoming !== "true") {
      const policy = await getCancellationPolicy();
      throw conflict("Please cancel your upcoming sessions first", "UPCOMING_SESSIONS", {
        sessions: upcoming.map((b) => ({
          id: b.id,
          startsAt: b.startsAt.toISOString(),
          status: b.status,
          refundPercent: b.status === "HELD" ? 0 : refundPercent(b.startsAt, new Date(), "CLIENT", policy),
        })),
      });
    }
    for (const b of upcoming) await cancelBooking(b.id, userId, "CLIENT", "Account deleted");
    const docs = await db
      .select({ id: documents.id, storageKey: documents.storageKey })
      .from(documents)
      .where(eq(documents.ownerClientId, clientId));
    const storage = getStorage();
    await Promise.all(docs.map((d) => storage.delete(d.storageKey).catch(() => undefined)));
    await db.transaction(async (tx) => {
      if (docs.length) {
        await tx.delete(documentPermissions).where(
          inArray(
            documentPermissions.documentId,
            docs.map((d) => d.id),
          ),
        );
        await tx.delete(documents).where(eq(documents.ownerClientId, clientId));
      }
      await tx.delete(familyMembers).where(eq(familyMembers.clientId, clientId));
      await tx.delete(matchingAnswers).where(eq(matchingAnswers.clientId, clientId));
      await tx.delete(selfCheckResults).where(eq(selfCheckResults.clientId, clientId));
      await tx.delete(favoriteProfessionals).where(eq(favoriteProfessionals.clientId, clientId));
      await tx
        .update(sessionMessages)
        .set({ bodyEncrypted: null, voiceKey: null })
        .where(eq(sessionMessages.senderUserId, userId));
      await tx.update(reviews).set({ isAnonymous: true }).where(eq(reviews.clientId, clientId));
      await tx.update(bookings).set({ clientNote: null }).where(eq(bookings.clientId, clientId));
      await tx
        .update(clients)
        .set({ nickname: "Deleted user", fullName: null, city: null, isAnonymous: true })
        .where(eq(clients.id, clientId));
      await tx
        .update(users)
        .set({
          email: null,
          phone: null,
          passwordHash: null,
          googleId: null,
          twoFactorSecretEncrypted: null,
          isActive: false,
          deletedAt: new Date(),
        })
        .where(eq(users.id, userId));
      await tx.delete(pushTokens).where(eq(pushTokens.userId, userId));
    });
    await revokeAllForUser(userId);
    await audit(req, "client.account_deleted", "client", clientId);
    res.clearCookie("hc_rt", { path: "/" });
    res.status(204).end();
  }),
);
