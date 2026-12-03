import type { MatchingAnswers } from "@healconnect/shared";
import { describe, expect, it } from "vitest";
import { type Candidate, hasRisk, isSerious, rankCandidates, scoreCandidate } from "./score";

const NOW = new Date("2026-12-07T06:00:00Z");
const base: MatchingAnswers = {
  mainConcern: "anxiety",
  duration: "months",
  language: "om",
  genderPreference: "ANY",
  budgetMax: 1000,
  currency: "ETB",
  sessionType: "VIDEO",
  openToMedication: "not_sure",
  thoughtsOfHarm: "no",
  dailyLifeImpact: "some",
};
const cand = (over: Partial<Candidate>): Candidate => ({
  id: "x",
  type: "COUNSELOR",
  gender: "FEMALE",
  city: "Addis Ababa",
  specializations: ["anxiety"],
  languages: ["om", "am"],
  sessionTypes: ["VIDEO", "CHAT"],
  minFee: { ETB: 800, USD: 20 },
  ratingAvg: 4.5,
  ratingCount: 10,
  nextAvailableAt: new Date(NOW.getTime() + 86400_000),
  acceptsAbroad: false,
  ...over,
});

describe("matching score (FR-15)", () => {
  it("gives the top score to a full match and explains why", () => {
    const r = scoreCandidate(base, cand({}), undefined, NOW);
    expect(r.score).toBeGreaterThan(90);
    expect(r.reasons).toContain("specialty");
    expect(r.reasons.length).toBeLessThanOrEqual(3);
  });

  it("ranks specialty and language above price", () => {
    const ranked = rankCandidates(
      base,
      [
        cand({
          id: "cheap-wrong",
          specializations: ["grief"],
          languages: ["en"],
          minFee: { ETB: 300, USD: 8 },
        }),
        cand({ id: "right-pricier", minFee: { ETB: 1150, USD: 30 } }),
      ],
      undefined,
      NOW,
    );
    expect(ranked[0]!.id).toBe("right-pricier");
  });

  it("gives half budget points up to 20% over budget, none beyond", () => {
    const within = scoreCandidate(base, cand({ minFee: { ETB: 1000, USD: 25 } }), undefined, NOW).score;
    const slightly = scoreCandidate(base, cand({ minFee: { ETB: 1150, USD: 25 } }), undefined, NOW).score;
    const far = scoreCandidate(base, cand({ minFee: { ETB: 2000, USD: 25 } }), undefined, NOW).score;
    expect(within - slightly).toBeCloseTo(7.5, 1);
    expect(slightly - far).toBeCloseTo(7.5, 1);
  });

  it("applies gender preference as a filter and city only for in-person", () => {
    const list = [cand({ id: "f", gender: "FEMALE" }), cand({ id: "m", gender: "MALE" })];
    expect(
      rankCandidates({ ...base, genderPreference: "MALE" }, list, undefined, NOW).map((x) => x.id),
    ).toEqual(["m"]);
    const inPerson = { ...base, sessionType: "IN_PERSON" as const, city: "Adama" };
    const ip = rankCandidates(
      inPerson,
      [
        cand({ id: "addis", sessionTypes: ["IN_PERSON"] }),
        cand({ id: "adama", city: "Adama", sessionTypes: ["IN_PERSON"] }),
      ],
      undefined,
      NOW,
    );
    expect(ip[0]!.id).toBe("adama");
  });

  it("recommends a psychiatrist for serious answers", () => {
    const serious = { ...base, duration: "year_plus" as const, dailyLifeImpact: "a_lot" as const };
    expect(isSerious(serious)).toBe(true);
    const ranked = rankCandidates(
      serious,
      [cand({ id: "counselor" }), cand({ id: "psychiatrist", type: "PSYCHIATRIST" })],
      undefined,
      NOW,
    );
    expect(ranked[0]!.id).toBe("psychiatrist");
    expect(ranked[0]!.reasons[0]).toBe("psychiatrist");
  });

  it("flags risk without filtering anyone out", () => {
    const risky = { ...base, thoughtsOfHarm: "sometimes" as const };
    expect(hasRisk(risky)).toBe(true);
    expect(rankCandidates(risky, [cand({})], undefined, NOW)).toHaveLength(1);
  });

  it("only suggests professionals who accept clients abroad when paying in USD online", () => {
    const usd = { ...base, currency: "USD" as const, budgetMax: 30 };
    const r = rankCandidates(
      usd,
      [cand({ id: "local" }), cand({ id: "abroad", acceptsAbroad: true })],
      undefined,
      NOW,
    );
    expect(r.map((x) => x.id)).toEqual(["abroad"]);
  });
});
