// Matching score (FR-15, Prompt 13). Pure function, easy to test and to tune.
//
// Each part gives 0..1, multiplied by its weight. Default weights (admin can change them in Settings):
//   specialization 35  - the most important: does the professional work with the main concern?
//   language       20  - talking in your own language matters a lot for therapy
//   budget         15  - full points if the price for the chosen session type fits; half if up to 20% over
//   sessionType    10  - offers the way the client wants to meet (video, voice, chat, phone, in person)
//   availability   10  - has a free time in the next 7 days (sooner is better)
//   city            5  - only counts for in-person sessions
//   rating          5  - Bayesian rating, so new professionals are not punished too much
// Safety: serious answers boost psychiatrists (who can assess and prescribe); risk answers never change the
// list but make the app show the crisis dialog first. Matching never blocks access to booking.
import type { MatchingAnswers, ProfessionalType, SessionType } from "@healconnect/shared";

export interface MatchWeights {
  specialization: number;
  language: number;
  budget: number;
  sessionType: number;
  availability: number;
  city: number;
  rating: number;
}

export const DEFAULT_WEIGHTS: MatchWeights = {
  specialization: 35,
  language: 20,
  budget: 15,
  sessionType: 10,
  availability: 10,
  city: 5,
  rating: 5,
};

export const CONCERN_SPECS: Record<MatchingAnswers["mainConcern"], string[]> = {
  anxiety: ["anxiety", "ocd"],
  depression: ["depression", "bipolar"],
  stress: ["stress", "work"],
  relationship: ["relationship", "couples"],
  trauma: ["trauma"],
  grief: ["grief"],
  addiction: ["addiction"],
  sleep: ["sleep"],
  other: [],
};

export interface Candidate {
  id: string;
  type: ProfessionalType;
  gender: "FEMALE" | "MALE";
  city: string;
  specializations: string[]; // slugs
  languages: string[];
  sessionTypes: SessionType[];
  minFee: { ETB: number; USD: number } | null; // for the chosen session type
  ratingAvg: number;
  ratingCount: number;
  nextAvailableAt: Date | null;
  acceptsAbroad: boolean;
}

export type Reason =
  "specialty" | "language" | "budget" | "sessionType" | "soon" | "city" | "rating" | "psychiatrist";

export function isSerious(a: MatchingAnswers): boolean {
  // Long-lasting with strong impact on daily life, or open to medication for mood/anxiety problems.
  return (
    (a.duration === "year_plus" && a.dailyLifeImpact === "a_lot") ||
    (a.openToMedication === "yes" && ["depression", "anxiety"].includes(a.mainConcern))
  );
}

export function hasRisk(a: MatchingAnswers): boolean {
  return a.thoughtsOfHarm !== "no";
}

export function scoreCandidate(
  a: MatchingAnswers,
  c: Candidate,
  w: MatchWeights = DEFAULT_WEIGHTS,
  now = new Date(),
): { score: number; reasons: Reason[] } {
  const reasons: { r: Reason; v: number }[] = [];
  let score = 0;
  const add = (r: Reason, weight: number, part: number) => {
    const v = weight * Math.max(0, Math.min(1, part));
    score += v;
    if (part >= 0.99) reasons.push({ r, v });
  };

  const wanted = CONCERN_SPECS[a.mainConcern];
  add(
    "specialty",
    w.specialization,
    wanted.length === 0 ? 0.5 : wanted.some((s) => c.specializations.includes(s)) ? 1 : 0,
  );
  add("language", w.language, c.languages.includes(a.language) ? 1 : 0);

  const fee = c.minFee?.[a.currency];
  add(
    "budget",
    w.budget,
    fee === undefined ? 0 : fee <= a.budgetMax ? 1 : fee <= a.budgetMax * 1.2 ? 0.5 : 0,
  );
  add("sessionType", w.sessionType, c.sessionTypes.includes(a.sessionType) ? 1 : 0);

  if (c.nextAvailableAt) {
    const days = (c.nextAvailableAt.getTime() - now.getTime()) / 86400_000;
    add("soon", w.availability, days <= 2 ? 1 : days <= 7 ? 0.6 : 0.2);
  }
  if (a.sessionType === "IN_PERSON") add("city", w.city, a.city && c.city === a.city ? 1 : 0);
  else score += w.city; // not relevant online: everyone gets the points, so it does not change ranking

  const bayes = (c.ratingAvg * c.ratingCount + 4 * 5) / (c.ratingCount + 5);
  add("rating", w.rating, (bayes - 3) / 2);

  if (isSerious(a) && c.type === "PSYCHIATRIST") {
    score += 15;
    reasons.unshift({ r: "psychiatrist", v: 100 });
  }
  // Gender preference is a hard filter (applied before scoring), not a score part.
  const top = reasons
    .sort((x, y) => y.v - x.v)
    .map((x) => x.r)
    .slice(0, 3);
  return { score: Math.round(score * 10) / 10, reasons: top };
}

export function rankCandidates(
  a: MatchingAnswers,
  list: Candidate[],
  w = DEFAULT_WEIGHTS,
  now = new Date(),
  limit = 5,
) {
  const abroad = a.currency === "USD";
  return (
    list
      .filter((c) => a.genderPreference === "ANY" || c.gender === a.genderPreference)
      // In-person must be offered; for online types a different online type is allowed (it just scores lower)
      .filter((c) => a.sessionType !== "IN_PERSON" || c.sessionTypes.includes("IN_PERSON"))
      .filter((c) => !abroad || c.acceptsAbroad || a.sessionType === "IN_PERSON")
      .map((c) => ({ id: c.id, ...scoreCandidate(a, c, w, now) }))
      .sort((x, y) => y.score - x.score)
      .slice(0, limit)
  );
}
