// Prompt 23: payment status changes follow SRS 12.5 exactly.
import { describe, expect, it } from "vitest";
import { canTransition } from "./payment.service";

describe("payment status transitions (SRS 12.5)", () => {
  it("allows the documented changes", () => {
    for (const to of ["SUCCESSFUL", "FAILED", "CANCELLED", "EXPIRED"] as const)
      expect(canTransition("PENDING", to)).toBe(true);
    expect(canTransition("SUCCESSFUL", "REFUNDED")).toBe(true);
    expect(canTransition("SUCCESSFUL", "PARTIALLY_REFUNDED")).toBe(true);
    expect(canTransition("PARTIALLY_REFUNDED", "REFUNDED")).toBe(true);
    expect(canTransition("EXPIRED", "SUCCESSFUL")).toBe(true); // late money is accepted, then refunded if needed
  });

  it("final states never change, and success never goes back", () => {
    for (const from of ["FAILED", "CANCELLED", "REFUNDED"] as const)
      for (const to of ["PENDING", "SUCCESSFUL", "FAILED", "REFUNDED"] as const)
        expect(canTransition(from, to)).toBe(false);
    expect(canTransition("SUCCESSFUL", "FAILED")).toBe(false);
    expect(canTransition("SUCCESSFUL", "PENDING")).toBe(false);
    expect(canTransition("PENDING", "REFUNDED")).toBe(false);
  });
});
