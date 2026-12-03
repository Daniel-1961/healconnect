import { describe, expect, it } from "vitest";
import { isAcceptablePin, LOCK_AFTER_MS, lockoutMs, shouldLock } from "./lock-logic";

describe("app lock rules (Prompt 21)", () => {
  it("locks only when enabled and away long enough", () => {
    expect(shouldLock(false, 0, LOCK_AFTER_MS * 10)).toBe(false);
    expect(shouldLock(true, null, 1000)).toBe(false);
    expect(shouldLock(true, 0, LOCK_AFTER_MS - 1)).toBe(false);
    expect(shouldLock(true, 0, LOCK_AFTER_MS)).toBe(true);
  });

  it("refuses weak PINs", () => {
    for (const bad of ["123", "1234567", "abcd", "1111", "000000", "1234", "4321", "890123", "3210"])
      expect(isAcceptablePin(bad)).toBe(false);
    for (const ok of ["1357", "2468", "9051", "482913"]) expect(isAcceptablePin(ok)).toBe(true);
  });

  it("waits longer after repeated wrong PINs, with a cap", () => {
    expect(lockoutMs(4)).toBe(0);
    expect(lockoutMs(5)).toBe(30_000);
    expect(lockoutMs(6)).toBe(60_000);
    expect(lockoutMs(20)).toBe(15 * 60_000);
  });
});
