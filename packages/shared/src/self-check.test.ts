import { describe, expect, it } from "vitest";
import { GAD7, PHQ9, scoreSelfCheck } from "./self-check";

describe("self-check scoring (FR-27)", () => {
  it("PHQ-9 bands follow the standard cut-offs", () => {
    const at = (total: number) => {
      const a = Array(9).fill(0);
      for (let i = 0; i < total; i++) a[i % 8]! += 1; // never use item 9 here
      return scoreSelfCheck(PHQ9, a);
    };
    expect(at(4).band).toBe("minimal");
    expect(at(5).band).toBe("mild");
    expect(at(10).band).toBe("moderate");
    expect(at(15).band).toBe("moderately_severe");
    expect(at(20).band).toBe("severe");
    expect(at(9).suggestHelp).toBe(false);
    expect(at(10).suggestHelp).toBe(true);
  });

  it("any answer above 0 on the self-harm item means crisis, even with a low score", () => {
    const r = scoreSelfCheck(PHQ9, [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(r.score).toBe(1);
    expect(r.crisis).toBe(true);
    expect(r.suggestHelp).toBe(true);
  });

  it("GAD-7 bands and no crisis item", () => {
    expect(scoreSelfCheck(GAD7, [3, 3, 3, 3, 3, 0, 0]).band).toBe("severe");
    expect(scoreSelfCheck(GAD7, [1, 1, 1, 1, 1, 1, 1]).band).toBe("mild");
    expect(scoreSelfCheck(GAD7, [3, 3, 3, 3, 3, 3, 3]).crisis).toBe(false);
  });

  it("rejects wrong answers", () => {
    expect(() => scoreSelfCheck(GAD7, [1, 1])).toThrow();
    expect(() => scoreSelfCheck(GAD7, [4, 0, 0, 0, 0, 0, 0])).toThrow();
  });

  it("every language has the same number of items and 4 options", () => {
    for (const def of [PHQ9, GAD7])
      for (const l of ["en", "am", "om"] as const) {
        expect(def.text[l].items).toHaveLength(def.text.en.items.length);
        expect(def.text[l].options).toHaveLength(4);
      }
  });
});
