// Care plans: follow-up after a session (see docs/wireframes/care-plan-wireframes.html).
// The professional proposes a plan (or records "no follow-up needed"); the client accepts, asks for changes
// or declines. Items are follow-up steps with a due date: a SESSION (booked through the normal booking flow),
// an ASSESSMENT (PHQ-9 / GAD-7, scored on the server) or an ASSIGNMENT (article or task, marked done).
// Timing (reminders, expiry, missed steps) runs in the existing 30-second sweep; every step is claimed with a
// conditional UPDATE so it happens once, even with two workers.
import { SELF_CHECKS, scoreSelfCheck, type CarePlanDto, type CarePlanItemDto } from "@healconnect/shared";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  bookings,
  carePlanItems,
  carePlans,
  clients,
  contentArticles,
  familyMembers,
  professionals,
} from "../../db/schema";
import { decryptText, encryptText } from "../../lib/crypto";
import { badRequest, conflict, notFound } from "../../lib/errors";
import { type NotifyEvent, notify } from "../notifications/notify";

type Plan = typeof carePlans.$inferSelect;
type Item = typeof carePlanItems.$inferSelect;

const DAY = 86_400_000;
export const CARE_TIMING = {
  answerDays: 7, // a proposal expires after this
  reminderDays: [2, 5], // remind the client about an unanswered proposal
  remindBeforeDays: 1, // remind the client before a step is due
  nudgeAfterDays: 3, // one nudge after a step is overdue
  missedAfterDays: 7, // then it is marked missed
  missedAfterDaysSession: 14, // sessions need time to book
};

export interface PlanItemInput {
  type: "SESSION" | "ASSESSMENT" | "ASSIGNMENT";
  dueAt: string;
  sessionType?: Item["sessionType"];
  tool?: "PHQ9" | "GAD7";
  articleId?: string;
  task?: string;
}
export interface PlanInput {
  message: string;
  goals: string[];
  items: PlanItemInput[];
}

// ---------- helpers ----------
async function clientUser(clientId: string) {
  const [c] = await db.select({ userId: clients.userId }).from(clients).where(eq(clients.id, clientId));
  return c!.userId;
}
async function proUser(professionalId: string) {
  const [p] = await db
    .select({ userId: professionals.userId })
    .from(professionals)
    .where(eq(professionals.id, professionalId));
  return p!.userId;
}
const toClient = async (p: Plan, event: NotifyEvent, date?: Date) =>
  notify(await clientUser(p.clientId), event, date ? { date } : {}, `/care/${p.id}`);
const toPro = async (p: Plan, event: NotifyEvent) =>
  notify(await proUser(p.professionalId), event, {}, `/pro/care/${p.id}`);

async function validateItems(items: PlanItemInput[], now: Date) {
  const articleIds = items.map((i) => i.articleId).filter((x): x is string => !!x);
  const published = articleIds.length
    ? (
        await db
          .select({ id: contentArticles.id })
          .from(contentArticles)
          .where(and(inArray(contentArticles.id, articleIds), eq(contentArticles.status, "PUBLISHED")))
      ).map((a) => a.id)
    : [];
  for (const [i, it] of items.entries()) {
    const due = new Date(it.dueAt);
    if (due.getTime() <= now.getTime() || due.getTime() > now.getTime() + 366 * DAY)
      throw badRequest(`Step ${i + 1}: the due date must be within the next year`, "INVALID_DUE_DATE");
    if (it.type === "SESSION" && !it.sessionType)
      throw badRequest(`Step ${i + 1}: choose a session type`, "SESSION_TYPE_REQUIRED");
    if (it.type === "ASSESSMENT" && !it.tool)
      throw badRequest(`Step ${i + 1}: choose an assessment`, "TOOL_REQUIRED");
    if (it.type === "ASSIGNMENT") {
      if (!it.articleId && !it.task?.trim())
        throw badRequest(`Step ${i + 1}: choose an article or write a task`, "ASSIGNMENT_REQUIRED");
      if (it.articleId && !published.includes(it.articleId))
        throw badRequest(`Step ${i + 1}: this article is not available`, "ARTICLE_NOT_FOUND");
    }
  }
}

function itemRows(planId: string, items: PlanItemInput[]) {
  return [...items]
    .sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime())
    .map((it, i) => ({
      planId,
      type: it.type,
      sortOrder: i,
      dueAt: new Date(it.dueAt),
      sessionType: it.type === "SESSION" ? it.sessionType! : null,
      tool: it.type === "ASSESSMENT" ? it.tool! : null,
      articleId: it.type === "ASSIGNMENT" ? (it.articleId ?? null) : null,
      taskEncrypted: it.type === "ASSIGNMENT" ? encryptText(it.task?.trim()) : null,
    }));
}

const proposalFields = (input: PlanInput, now: Date) => ({
  status: "PROPOSED" as const,
  messageEncrypted: encryptText(input.message.trim()),
  goalsEncrypted: encryptText(JSON.stringify(input.goals.map((g) => g.trim()).filter(Boolean))),
  clientCommentEncrypted: null,
  proposedAt: now,
  expiresAt: new Date(now.getTime() + CARE_TIMING.answerDays * DAY),
  remindersSent: 0,
  respondedAt: null,
});

async function loadPlan(id: string, owner: { clientId: string } | { professionalId: string }) {
  const [p] = await db
    .select()
    .from(carePlans)
    .where(
      and(
        eq(carePlans.id, id),
        "clientId" in owner
          ? eq(carePlans.clientId, owner.clientId)
          : eq(carePlans.professionalId, owner.professionalId),
      ),
    );
  if (!p) throw notFound("We could not find this plan", "CARE_PLAN_NOT_FOUND");
  return p;
}

function requireStatus(p: Plan, ...allowed: Plan["status"][]) {
  if (!allowed.includes(p.status))
    throw conflict("This plan cannot be changed in its current state", "CARE_PLAN_WRONG_STATE", {
      status: p.status,
    });
}

/** Update the plan only if it is still in the expected state (guards against double clicks and races). */
async function transition(p: Plan, from: Plan["status"][], set: Partial<Plan>) {
  const [u] = await db
    .update(carePlans)
    .set(set)
    .where(and(eq(carePlans.id, p.id), inArray(carePlans.status, from)))
    .returning();
  if (!u) throw conflict("This plan was changed meanwhile. Please reload.", "CARE_PLAN_WRONG_STATE");
  return u;
}

async function cancelPendingItems(planId: string) {
  await db
    .update(carePlanItems)
    .set({ status: "CANCELLED" })
    .where(and(eq(carePlanItems.planId, planId), eq(carePlanItems.status, "PENDING")));
}

/** An active plan with no pending steps left is completed. */
async function completeIfDone(planId: string) {
  const [left] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(carePlanItems)
    .where(and(eq(carePlanItems.planId, planId), eq(carePlanItems.status, "PENDING")));
  if ((left?.n ?? 0) === 0)
    await db
      .update(carePlans)
      .set({ status: "COMPLETED", endedAt: new Date() })
      .where(and(eq(carePlans.id, planId), eq(carePlans.status, "ACTIVE")));
}

// ---------- professional ----------
/** Create the plan for a completed session, or record that no follow-up is needed. */
export async function createPlan(
  professionalId: string,
  bookingId: string,
  input: PlanInput | { noFollowUp: true; note?: string },
  now = new Date(),
): Promise<Plan> {
  const [b] = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.professionalId, professionalId)));
  if (!b) throw notFound("We could not find this session", "BOOKING_NOT_FOUND");
  if (b.status !== "COMPLETED")
    throw badRequest("Next steps can be set once the session is completed", "SESSION_NOT_COMPLETED");
  const base = {
    clientId: b.clientId,
    professionalId,
    familyMemberId: b.familyMemberId,
    sourceBookingId: b.id,
  };
  if ("noFollowUp" in input) {
    const [p] = await db
      .insert(carePlans)
      .values({
        ...base,
        status: "NO_FOLLOW_UP",
        messageEncrypted: encryptText(input.note?.trim()),
        endedAt: now,
      })
      .onConflictDoNothing()
      .returning();
    if (!p) throw conflict("Next steps were already set for this session", "CARE_PLAN_EXISTS");
    return p;
  }
  await validateItems(input.items, now);
  const p = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(carePlans)
      .values({ ...base, ...proposalFields(input, now) })
      .onConflictDoNothing()
      .returning();
    if (!row) throw conflict("Next steps were already set for this session", "CARE_PLAN_EXISTS");
    await tx.insert(carePlanItems).values(itemRows(row.id, input.items));
    return row;
  });
  await toClient(p, "care_plan_proposed");
  return p;
}

/** Revise a proposal (or answer a change request) and send it again: the 7 days start over. */
export async function revisePlan(professionalId: string, planId: string, input: PlanInput, now = new Date()) {
  const p = await loadPlan(planId, { professionalId });
  requireStatus(p, "PROPOSED", "CHANGES_REQUESTED");
  await validateItems(input.items, now);
  const u = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(carePlans)
      .set(proposalFields(input, now))
      .where(and(eq(carePlans.id, p.id), inArray(carePlans.status, ["PROPOSED", "CHANGES_REQUESTED"])))
      .returning();
    if (!row) throw conflict("This plan was changed meanwhile. Please reload.", "CARE_PLAN_WRONG_STATE");
    await tx.delete(carePlanItems).where(eq(carePlanItems.planId, p.id));
    await tx.insert(carePlanItems).values(itemRows(p.id, input.items));
    return row;
  });
  await toClient(u, "care_plan_proposed");
  return u;
}

export async function endPlan(professionalId: string, planId: string) {
  const p = await loadPlan(planId, { professionalId });
  const from: Plan["status"][] = ["PROPOSED", "CHANGES_REQUESTED", "ACTIVE"];
  requireStatus(p, ...from);
  const u = await transition(p, from, { status: "ENDED", endedAt: new Date() });
  await cancelPendingItems(p.id);
  if (p.status === "ACTIVE") await toClient(u, "care_plan_ended");
  return u;
}

// ---------- client ----------
export async function acceptPlan(clientId: string, planId: string, now = new Date()) {
  const p = await loadPlan(planId, { clientId });
  requireStatus(p, "PROPOSED");
  if (p.expiresAt && p.expiresAt <= now) throw conflict("This plan has expired", "CARE_PLAN_EXPIRED");
  const u = await transition(p, ["PROPOSED"], { status: "ACTIVE", respondedAt: now, consentAt: now });
  await toPro(u, "care_plan_accepted");
  return u;
}

export async function requestChanges(clientId: string, planId: string, comment: string) {
  const p = await loadPlan(planId, { clientId });
  requireStatus(p, "PROPOSED");
  const u = await transition(p, ["PROPOSED"], {
    status: "CHANGES_REQUESTED",
    clientCommentEncrypted: encryptText(comment.trim()),
    respondedAt: new Date(),
    expiresAt: null, // waiting for the professional now
  });
  await toPro(u, "care_plan_changes_requested");
  return u;
}

export async function declinePlan(clientId: string, planId: string, reason?: string) {
  const p = await loadPlan(planId, { clientId });
  requireStatus(p, "PROPOSED", "CHANGES_REQUESTED");
  const u = await transition(p, ["PROPOSED", "CHANGES_REQUESTED"], {
    status: "DECLINED",
    clientCommentEncrypted: encryptText(reason?.trim()) ?? p.clientCommentEncrypted,
    respondedAt: new Date(),
    endedAt: new Date(),
  });
  await cancelPendingItems(p.id);
  await toPro(u, "care_plan_declined");
  return u;
}

async function openItem(clientId: string, planId: string, itemId: string, type: Item["type"]) {
  const p = await loadPlan(planId, { clientId });
  requireStatus(p, "ACTIVE");
  const [it] = await db
    .select()
    .from(carePlanItems)
    .where(and(eq(carePlanItems.id, itemId), eq(carePlanItems.planId, p.id), eq(carePlanItems.type, type)));
  if (!it) throw notFound("We could not find this step", "CARE_ITEM_NOT_FOUND");
  // A missed step can still be done late.
  if (it.status !== "PENDING" && it.status !== "MISSED")
    throw conflict("This step is already done", "CARE_ITEM_DONE");
  return { p, it };
}

export async function submitAssessment(clientId: string, planId: string, itemId: string, answers: number[]) {
  const { p, it } = await openItem(clientId, planId, itemId, "ASSESSMENT");
  const def = SELF_CHECKS[it.tool === "GAD7" ? "gad7" : "phq9"];
  let r;
  try {
    r = scoreSelfCheck(def, answers); // never trust a score sent by the browser
  } catch {
    throw badRequest("Answers do not match this assessment", "ANSWERS_MISMATCH");
  }
  // Only score, band and the safety flag are kept. Individual answers are not stored.
  const [u] = await db
    .update(carePlanItems)
    .set({ status: "DONE", score: r.score, band: r.band, flagged: r.crisis, completedAt: new Date() })
    .where(and(eq(carePlanItems.id, it.id), inArray(carePlanItems.status, ["PENDING", "MISSED"])))
    .returning();
  if (!u) throw conflict("This step is already done", "CARE_ITEM_DONE");
  if (r.crisis) await toPro(p, "care_assessment_alert");
  await completeIfDone(p.id);
  return { score: r.score, band: r.band, crisis: r.crisis };
}

export async function markAssignmentDone(clientId: string, planId: string, itemId: string) {
  const { p, it } = await openItem(clientId, planId, itemId, "ASSIGNMENT");
  await db
    .update(carePlanItems)
    .set({ status: "DONE", completedAt: new Date() })
    .where(and(eq(carePlanItems.id, it.id), inArray(carePlanItems.status, ["PENDING", "MISSED"])));
  await completeIfDone(p.id);
}

// ---------- hooks ----------
/**
 * Called when a booking is completed. A session with the same professional, booked after the plan was
 * accepted, counts as the plan's earliest open session step. Kept simple on purpose: no link at booking time.
 */
export async function sessionCompletedForCarePlan(b: typeof bookings.$inferSelect) {
  const [p] = await db
    .select()
    .from(carePlans)
    .where(
      and(
        eq(carePlans.clientId, b.clientId),
        eq(carePlans.professionalId, b.professionalId),
        eq(carePlans.status, "ACTIVE"),
        lte(carePlans.respondedAt, b.createdAt),
      ),
    )
    .orderBy(asc(carePlans.createdAt))
    .limit(1);
  if (!p) return;
  const [it] = await db
    .select({ id: carePlanItems.id })
    .from(carePlanItems)
    .where(
      and(
        eq(carePlanItems.planId, p.id),
        eq(carePlanItems.type, "SESSION"),
        inArray(carePlanItems.status, ["PENDING", "MISSED"]),
      ),
    )
    .orderBy(asc(carePlanItems.dueAt))
    .limit(1);
  if (!it) return;
  await db
    .update(carePlanItems)
    .set({ status: "DONE", bookingId: b.id, completedAt: new Date() })
    .where(eq(carePlanItems.id, it.id));
  await completeIfDone(p.id);
}

// ---------- sweep ----------
/** Reminders, expiry and missed steps. Safe to run often: each step is claimed once. */
export async function sweepCarePlans(now = new Date()) {
  const ago = (days: number) => new Date(now.getTime() - days * DAY);

  // Unanswered proposals: reminders on day 2 and day 5, then expiry.
  const [r1, r2] = CARE_TIMING.reminderDays;
  for (const [sent, day] of [
    [0, r1!],
    [1, r2!],
  ] as const) {
    const due = await db
      .update(carePlans)
      .set({ remindersSent: sent + 1 })
      .where(
        and(
          eq(carePlans.status, "PROPOSED"),
          eq(carePlans.remindersSent, sent),
          lte(carePlans.proposedAt, ago(day)),
          sql`${carePlans.expiresAt} > ${now}`,
        ),
      )
      .returning();
    for (const p of due) await toClient(p, "care_plan_reminder");
  }
  const expired = await db
    .update(carePlans)
    .set({ status: "EXPIRED", endedAt: now })
    .where(and(eq(carePlans.status, "PROPOSED"), lte(carePlans.expiresAt, now)))
    .returning();
  for (const p of expired) {
    await cancelPendingItems(p.id);
    await toPro(p, "care_plan_expired");
  }

  // Steps of active plans. A session step is not chased while the client has a session booked with
  // this professional: it will be done when that session completes.
  const active = sql`${carePlanItems.planId} IN (SELECT id FROM care_plans WHERE status = 'ACTIVE')`;
  const notBooked = sql`NOT (${carePlanItems.type} = 'SESSION' AND EXISTS (
    SELECT 1 FROM bookings bk JOIN care_plans cp ON cp.id = ${carePlanItems.planId}
    WHERE bk.client_id = cp.client_id AND bk.professional_id = cp.professional_id
      AND bk.status IN ('HELD', 'PENDING_ACCEPT', 'CONFIRMED')))`;
  const withPlan = async (rows: Item[], fn: (p: Plan, it: Item) => Promise<void>) => {
    if (!rows.length) return;
    const plans = await db
      .select()
      .from(carePlans)
      .where(inArray(carePlans.id, [...new Set(rows.map((r) => r.planId))]));
    for (const it of rows)
      await fn(
        plans.find((x) => x.id === it.planId)!,
        it,
      );
  };

  const dueSoon = await db
    .update(carePlanItems)
    .set({ remindedAt: now })
    .where(
      and(
        eq(carePlanItems.status, "PENDING"),
        isNull(carePlanItems.remindedAt),
        lte(carePlanItems.dueAt, new Date(now.getTime() + CARE_TIMING.remindBeforeDays * DAY)),
        gte(carePlanItems.dueAt, ago(CARE_TIMING.nudgeAfterDays)), // accepted late: skip straight to the nudge
        active,
        notBooked,
      ),
    )
    .returning();
  await withPlan(dueSoon, (p, it) => toClient(p, "care_item_due", it.dueAt));

  const overdue = await db
    .update(carePlanItems)
    .set({ nudgedAt: now })
    .where(
      and(
        eq(carePlanItems.status, "PENDING"),
        isNull(carePlanItems.nudgedAt),
        lte(carePlanItems.dueAt, ago(CARE_TIMING.nudgeAfterDays)),
        active,
        notBooked,
      ),
    )
    .returning();
  await withPlan(overdue, (p) => toClient(p, "care_item_overdue"));

  const missed = await db
    .update(carePlanItems)
    .set({ status: "MISSED" })
    .where(
      and(
        eq(carePlanItems.status, "PENDING"),
        or(
          and(
            eq(carePlanItems.type, "SESSION"),
            lte(carePlanItems.dueAt, ago(CARE_TIMING.missedAfterDaysSession)),
          ),
          and(
            inArray(carePlanItems.type, ["ASSESSMENT", "ASSIGNMENT"]),
            lte(carePlanItems.dueAt, ago(CARE_TIMING.missedAfterDays)),
          ),
        ),
        active,
        notBooked,
      ),
    )
    .returning();
  await withPlan(missed, (p) => toPro(p, "care_item_missed"));
  for (const id of new Set(missed.map((m) => m.planId))) await completeIfDone(id);
}

// ---------- reading ----------
export async function toPlanDtos(rows: Plan[], viewer: "client" | "professional"): Promise<CarePlanDto[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [items, pros, cls, fams, srcs] = await Promise.all([
    db
      .select()
      .from(carePlanItems)
      .where(inArray(carePlanItems.planId, ids))
      .orderBy(asc(carePlanItems.sortOrder)),
    db
      .select()
      .from(professionals)
      .where(inArray(professionals.id, [...new Set(rows.map((r) => r.professionalId))])),
    db
      .select()
      .from(clients)
      .where(inArray(clients.id, [...new Set(rows.map((r) => r.clientId))])),
    db
      .select()
      .from(familyMembers)
      .where(
        inArray(
          familyMembers.id,
          rows.map((r) => r.familyMemberId).filter((x): x is string => !!x),
        ),
      ),
    db
      .select({ id: bookings.id, shareRealName: bookings.shareRealName })
      .from(bookings)
      .where(
        inArray(
          bookings.id,
          rows.map((r) => r.sourceBookingId),
        ),
      ),
  ]);
  const articleIds = items.map((i) => i.articleId).filter((x): x is string => !!x);
  const articles = articleIds.length
    ? await db
        .select({ id: contentArticles.id, slug: contentArticles.slug, title: contentArticles.title })
        .from(contentArticles)
        .where(inArray(contentArticles.id, articleIds))
    : [];

  return rows.map((p) => {
    const pro = pros.find((x) => x.id === p.professionalId)!;
    const c = cls.find((x) => x.id === p.clientId)!;
    const fam = fams.find((f) => f.id === p.familyMemberId);
    // Same anonymity rule as bookings: the professional sees the nickname unless the real name was shared.
    const shared = srcs.find((s) => s.id === p.sourceBookingId)?.shareRealName && !!c.fullName;
    const baseName = viewer === "professional" && shared ? c.fullName! : c.nickname;
    const mine = items.filter((i) => i.planId === p.id);
    const counted = mine.filter((i) => i.status !== "CANCELLED");
    return {
      id: p.id,
      status: p.status,
      sourceBookingId: p.sourceBookingId,
      message: decryptText(p.messageEncrypted),
      goals: JSON.parse(decryptText(p.goalsEncrypted) ?? "[]") as string[],
      clientComment: decryptText(p.clientCommentEncrypted),
      proposedAt: p.proposedAt?.toISOString() ?? null,
      expiresAt: p.expiresAt?.toISOString() ?? null,
      respondedAt: p.respondedAt?.toISOString() ?? null,
      endedAt: p.endedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      professional: {
        id: pro.id,
        slug: pro.slug,
        fullName: pro.fullName,
        title: pro.title,
        photoUrl: pro.photoUrl,
      },
      client: { id: c.id, displayName: fam ? `${fam.name} (${baseName})` : baseName },
      items: mine.map((i): CarePlanItemDto => {
        const a = articles.find((x) => x.id === i.articleId);
        return {
          id: i.id,
          type: i.type,
          status: i.status,
          dueAt: i.dueAt.toISOString(),
          sessionType: i.sessionType,
          tool: i.tool as CarePlanItemDto["tool"],
          article: a ?? null,
          task: decryptText(i.taskEncrypted),
          bookingId: i.bookingId,
          completedAt: i.completedAt?.toISOString() ?? null,
          // Scores are shown to the professional only (client view has no scores for now).
          ...(viewer === "professional" ? { score: i.score, band: i.band, flagged: i.flagged } : {}),
        };
      }),
      progress: { done: counted.filter((i) => i.status === "DONE").length, total: counted.length },
    };
  });
}

export const clientPlans = (clientId: string) =>
  db
    .select()
    .from(carePlans)
    .where(and(eq(carePlans.clientId, clientId), sql`${carePlans.status} <> 'NO_FOLLOW_UP'`))
    .orderBy(desc(carePlans.createdAt));

/** The professional's list. "attention" = needs a decision or something went wrong in the last 14 days. */
export async function proPlans(professionalId: string, filter: "attention" | "waiting" | "active" | "all") {
  const recent = new Date(Date.now() - 14 * DAY);
  const mine = eq(carePlans.professionalId, professionalId);
  const where =
    filter === "waiting"
      ? and(mine, eq(carePlans.status, "PROPOSED"))
      : filter === "active"
        ? and(mine, eq(carePlans.status, "ACTIVE"))
        : filter === "attention"
          ? and(
              mine,
              or(
                eq(carePlans.status, "CHANGES_REQUESTED"),
                and(inArray(carePlans.status, ["DECLINED", "EXPIRED"]), gte(carePlans.updatedAt, recent)),
                and(
                  eq(carePlans.status, "ACTIVE"),
                  sql`EXISTS (SELECT 1 FROM care_plan_items i WHERE i.plan_id = ${carePlans.id}
                    AND ((i.flagged AND i.completed_at >= ${recent}) OR (i.status = 'MISSED' AND i.due_at >= ${recent})))`,
                ),
              ),
            )
          : and(mine, sql`${carePlans.status} <> 'NO_FOLLOW_UP'`);
  return db.select().from(carePlans).where(where).orderBy(desc(carePlans.updatedAt)).limit(200);
}

/** Completed sessions of the last 30 days with no next-steps decision yet. */
/**
 * Clients whose latest completed session (last 30 days) still needs a next-steps decision: one row per person
 * (a client, or a family member booked under them). Older sessions of the same person are not listed, and a
 * person with a plan that is waiting or running needs no decision.
 */
export async function decisionsDue(professionalId: string) {
  const rows = await db
    .select({
      bookingId: bookings.id,
      clientId: bookings.clientId,
      familyMemberId: bookings.familyMemberId,
      endedAt: bookings.endsAt,
      nickname: clients.nickname,
      fullName: clients.fullName,
      shareRealName: bookings.shareRealName,
      familyName: familyMembers.name,
      planId: carePlans.id,
    })
    .from(bookings)
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .leftJoin(familyMembers, eq(familyMembers.id, bookings.familyMemberId))
    .leftJoin(carePlans, eq(carePlans.sourceBookingId, bookings.id))
    .where(
      and(
        eq(bookings.professionalId, professionalId),
        eq(bookings.status, "COMPLETED"),
        gte(bookings.endsAt, new Date(Date.now() - 30 * DAY)),
      ),
    )
    .orderBy(desc(bookings.endsAt))
    .limit(500);
  const person = (r: { clientId: string; familyMemberId: string | null }) =>
    `${r.clientId}:${r.familyMemberId ?? ""}`;

  // The latest session of each person; due only if it has no decision yet
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(person(r))) latest.set(person(r), r);
  const due = [...latest.values()].filter((r) => !r.planId);
  if (!due.length) return [];

  const open = await db
    .select({ clientId: carePlans.clientId, familyMemberId: carePlans.familyMemberId })
    .from(carePlans)
    .where(
      and(
        eq(carePlans.professionalId, professionalId),
        inArray(
          carePlans.clientId,
          due.map((r) => r.clientId),
        ),
        inArray(carePlans.status, ["PROPOSED", "CHANGES_REQUESTED", "ACTIVE"]),
      ),
    );
  const busy = new Set(open.map(person));

  return due
    .filter((r) => !busy.has(person(r)))
    .map((r) => {
      const base = r.shareRealName && r.fullName ? r.fullName : r.nickname;
      return {
        bookingId: r.bookingId,
        clientDisplayName: r.familyName ? `${r.familyName} (${base})` : base,
        endedAt: r.endedAt.toISOString(),
      };
    });
}

export async function planForBooking(professionalId: string, bookingId: string) {
  const [p] = await db
    .select()
    .from(carePlans)
    .where(and(eq(carePlans.sourceBookingId, bookingId), eq(carePlans.professionalId, professionalId)));
  return p ?? null;
}

export { loadPlan };
