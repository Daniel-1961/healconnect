// "Get matched" (FR-15, Prompt 13). Works for guests too; saved for logged-in clients so they can redo it.
import { matchingAnswersSchema, type ProfessionalType, type SessionType } from "@healconnect/shared";
import { and, desc, eq, inArray } from "drizzle-orm";
import { Router } from "express";
import { db } from "../../db";
import {
  consultationFees,
  matchingAnswers,
  professionalLanguages,
  professionalSpecializations,
  professionals,
  specializations,
} from "../../db/schema";
import { localeOf } from "../../lib/locale";
import { getSetting } from "../../lib/settings";
import { ah, parse } from "../../lib/validate";
import { optionalAuth, requireClient, clientIdOf } from "../../middleware/auth";
import { computeNextAvailable, loadCards } from "../discovery/discovery.service";
import { DEFAULT_WEIGHTS, type MatchWeights, hasRisk, isSerious, rankCandidates } from "./score";

export const matchingRouter = Router();

matchingRouter.post(
  "/matching",
  optionalAuth,
  ah(async (req, res) => {
    const a = parse(matchingAnswersSchema, req.body);
    const weights = {
      ...DEFAULT_WEIGHTS,
      ...(await getSetting<Partial<MatchWeights>>("matching_weights", {})),
    };
    const pros = await db
      .select()
      .from(professionals)
      .where(and(eq(professionals.status, "APPROVED"), eq(professionals.isActive, true)));
    const ids = pros.map((p) => p.id);
    const [specs, langs, fees, next] = await Promise.all([
      db
        .select({ pid: professionalSpecializations.professionalId, slug: specializations.slug })
        .from(professionalSpecializations)
        .innerJoin(specializations, eq(specializations.id, professionalSpecializations.specializationId))
        .where(inArray(professionalSpecializations.professionalId, ids)),
      db.select().from(professionalLanguages).where(inArray(professionalLanguages.professionalId, ids)),
      db
        .select()
        .from(consultationFees)
        .where(
          and(inArray(consultationFees.professionalId, ids), eq(consultationFees.sessionType, a.sessionType)),
        ),
      computeNextAvailable(ids, new Date()),
    ]);
    const candidates = pros.map((p) => {
      const f = fees.filter((x) => x.professionalId === p.id);
      return {
        id: p.id,
        type: p.type as ProfessionalType,
        gender: p.gender,
        city: p.city,
        specializations: specs.filter((s) => s.pid === p.id).map((s) => s.slug),
        languages: langs.filter((l) => l.professionalId === p.id).map((l) => l.languageCode),
        sessionTypes: p.sessionTypes as SessionType[],
        minFee: f.length
          ? { ETB: Math.min(...f.map((x) => x.priceEtb)), USD: Math.min(...f.map((x) => x.priceUsd)) }
          : null,
        ratingAvg: p.ratingAvg,
        ratingCount: p.ratingCount,
        nextAvailableAt: next.get(p.id) ?? null,
        acceptsAbroad: p.acceptsAbroad,
      };
    });
    const ranked = rankCandidates(a, candidates, weights);
    // Same card shape as search results, in ranked order
    const cards = await loadCards(
      ranked.map((r) => r.id),
      localeOf(req),
      next,
    );
    const byId = new Map(cards.map((c) => [c.id, c]));
    const results = ranked
      .filter((r) => byId.has(r.id))
      .map((r) => ({ professional: byId.get(r.id)!, score: r.score, reasons: r.reasons }));
    const riskFlag = hasRisk(a);
    // ?rerun=1: the page showing the last result again with fresh availability; not saved a second time
    if (req.user?.clientId && req.query.rerun !== "1") {
      await db.insert(matchingAnswers).values({
        clientId: req.user.clientId,
        answers: a,
        resultIds: results.map((r) => r.professional.id),
        riskFlag,
      });
    }
    res.json({ results, showCrisis: riskFlag, recommendPsychiatrist: isSerious(a) });
  }),
);

matchingRouter.get(
  "/matching/latest",
  requireClient,
  ah(async (req, res) => {
    const [row] = await db
      .select()
      .from(matchingAnswers)
      .where(eq(matchingAnswers.clientId, clientIdOf(req)))
      .orderBy(desc(matchingAnswers.createdAt))
      .limit(1);
    res.json(row ? { answers: row.answers, createdAt: row.createdAt } : null);
  }),
);
