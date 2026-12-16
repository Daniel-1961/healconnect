// Care plan API: the professional proposes, the client answers and follows the plan.
import { SESSION_TYPES } from "@healconnect/shared";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../../lib/audit";
import { notFound } from "../../lib/errors";
import { ah, parse } from "../../lib/validate";
import { clientIdOf, professionalIdOf, requireClient, requireProfessional } from "../../middleware/auth";
import {
  acceptPlan,
  clientPlans,
  createPlan,
  decisionsDue,
  declinePlan,
  endPlan,
  loadPlan,
  markAssignmentDone,
  planForBooking,
  proPlans,
  requestChanges,
  revisePlan,
  submitAssessment,
  toPlanDtos,
} from "./careplans.service";

export const carePlansRouter = Router();

const item = z.object({
  type: z.enum(["SESSION", "ASSESSMENT", "ASSIGNMENT"]),
  dueAt: z.string().datetime({ offset: true }),
  sessionType: z.enum(SESSION_TYPES).optional(),
  tool: z.enum(["PHQ9", "GAD7"]).optional(),
  articleId: z.string().uuid().optional(),
  task: z.string().trim().max(300).optional(),
});
const plan = z.object({
  message: z.string().trim().min(1).max(2000),
  goals: z.array(z.string().trim().min(1).max(200)).max(3).default([]),
  items: z.array(item).min(1).max(20),
});
const createBody = z.union([
  z.object({
    bookingId: z.string().uuid(),
    noFollowUp: z.literal(true),
    note: z.string().trim().max(1000).optional(),
  }),
  plan.extend({ bookingId: z.string().uuid() }),
]);

const one = async (p: Parameters<typeof toPlanDtos>[0][number], viewer: "client" | "professional") =>
  (await toPlanDtos([p], viewer))[0];

// ---------- professional ----------
carePlansRouter.post(
  "/pro/care-plans",
  ...requireProfessional,
  ah(async (req, res) => {
    const body = parse(createBody, req.body);
    const proId = professionalIdOf(req);
    const p = await createPlan(proId, body.bookingId, body);
    await audit(
      req,
      p.status === "NO_FOLLOW_UP" ? "care_plan.no_follow_up" : "care_plan.create",
      "care_plan",
      p.id,
    );
    res.status(201).json(await one(p, "professional"));
  }),
);

carePlansRouter.get(
  "/pro/care-plans",
  ...requireProfessional,
  ah(async (req, res) => {
    const q = parse(
      z.object({
        filter: z.enum(["attention", "waiting", "active", "all"]).default("all"),
        bookingId: z.string().uuid().optional(),
      }),
      req.query,
    );
    const proId = professionalIdOf(req);
    if (q.bookingId) {
      const p = await planForBooking(proId, q.bookingId);
      res.json(p ? await toPlanDtos([p], "professional") : []);
      return;
    }
    res.json(await toPlanDtos(await proPlans(proId, q.filter), "professional"));
  }),
);

/** Completed sessions still waiting for a next-steps decision. */
carePlansRouter.get(
  "/pro/care-plans/decisions-due",
  ...requireProfessional,
  ah(async (req, res) => {
    res.json(await decisionsDue(professionalIdOf(req)));
  }),
);

carePlansRouter.get(
  "/pro/care-plans/:id",
  ...requireProfessional,
  ah(async (req, res) => {
    const p = await loadPlan(req.params.id!, { professionalId: professionalIdOf(req) });
    await audit(req, "care_plan.view", "care_plan", p.id);
    res.json(await one(p, "professional"));
  }),
);

carePlansRouter.put(
  "/pro/care-plans/:id",
  ...requireProfessional,
  ah(async (req, res) => {
    const body = parse(plan, req.body);
    const p = await revisePlan(professionalIdOf(req), req.params.id!, body);
    await audit(req, "care_plan.revise", "care_plan", p.id);
    res.json(await one(p, "professional"));
  }),
);

carePlansRouter.post(
  "/pro/care-plans/:id/end",
  ...requireProfessional,
  ah(async (req, res) => {
    const p = await endPlan(professionalIdOf(req), req.params.id!);
    await audit(req, "care_plan.end", "care_plan", p.id);
    res.json(await one(p, "professional"));
  }),
);

// ---------- client ----------
carePlansRouter.get(
  "/care-plans",
  ...requireClient,
  ah(async (req, res) => {
    res.json(await toPlanDtos(await clientPlans(clientIdOf(req)), "client"));
  }),
);

carePlansRouter.get(
  "/care-plans/:id",
  ...requireClient,
  ah(async (req, res) => {
    const p = await loadPlan(req.params.id!, { clientId: clientIdOf(req) });
    if (p.status === "NO_FOLLOW_UP") throw notFound("We could not find this plan", "CARE_PLAN_NOT_FOUND");
    res.json(await one(p, "client"));
  }),
);

carePlansRouter.post(
  "/care-plans/:id/accept",
  ...requireClient,
  ah(async (req, res) => {
    const p = await acceptPlan(clientIdOf(req), req.params.id!);
    await audit(req, "care_plan.accept", "care_plan", p.id, { consent: "share_results_with_professional" });
    res.json(await one(p, "client"));
  }),
);

carePlansRouter.post(
  "/care-plans/:id/request-changes",
  ...requireClient,
  ah(async (req, res) => {
    const { comment } = parse(z.object({ comment: z.string().trim().min(1).max(1000) }), req.body);
    const p = await requestChanges(clientIdOf(req), req.params.id!, comment);
    await audit(req, "care_plan.request_changes", "care_plan", p.id);
    res.json(await one(p, "client"));
  }),
);

carePlansRouter.post(
  "/care-plans/:id/decline",
  ...requireClient,
  ah(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().max(1000).optional() }), req.body ?? {});
    const p = await declinePlan(clientIdOf(req), req.params.id!, reason);
    await audit(req, "care_plan.decline", "care_plan", p.id);
    res.json(await one(p, "client"));
  }),
);

carePlansRouter.post(
  "/care-plans/:id/items/:itemId/assessment",
  ...requireClient,
  ah(async (req, res) => {
    const { answers } = parse(
      z.object({ answers: z.array(z.number().int().min(0).max(3)).max(9) }),
      req.body,
    );
    res
      .status(201)
      .json(await submitAssessment(clientIdOf(req), req.params.id!, req.params.itemId!, answers));
  }),
);

carePlansRouter.post(
  "/care-plans/:id/items/:itemId/done",
  ...requireClient,
  ah(async (req, res) => {
    await markAssignmentDone(clientIdOf(req), req.params.id!, req.params.itemId!);
    res.status(204).end();
  }),
);
