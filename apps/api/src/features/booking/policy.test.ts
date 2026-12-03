import { describe, expect, it } from "vitest";
import { canReschedule, professionalShare, refundAmount, refundPercent } from "./policy";

const start = new Date("2026-12-10T07:00:00Z");
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);

describe("refund rules", () => {
  it("gives 100% at 24h or more, 50% from 4h, 0% under 4h for client cancellations", () => {
    expect(refundPercent(start, hoursBefore(48), "CLIENT")).toBe(100);
    expect(refundPercent(start, hoursBefore(24), "CLIENT")).toBe(100);
    expect(refundPercent(start, hoursBefore(23.9), "CLIENT")).toBe(50);
    expect(refundPercent(start, hoursBefore(4), "CLIENT")).toBe(50);
    expect(refundPercent(start, hoursBefore(3.5), "CLIENT")).toBe(0);
  });
  it("always refunds 100% when the professional or system cancels", () => {
    expect(refundPercent(start, hoursBefore(1), "PROFESSIONAL")).toBe(100);
    expect(refundPercent(start, hoursBefore(1), "SYSTEM")).toBe(100);
  });
  it("rounds refund and share to whole units", () => {
    expect(refundAmount(1250, 50)).toBe(625);
    expect(refundAmount(25, 50)).toBe(13);
    expect(professionalShare(1000, 15)).toBe(850);
    expect(professionalShare(25, 15)).toBe(21);
  });
  it("allows reschedule only 24h+ ahead and at most twice", () => {
    expect(canReschedule(start, hoursBefore(30), 0)).toBe(true);
    expect(canReschedule(start, hoursBefore(10), 0)).toBe(false);
    expect(canReschedule(start, hoursBefore(30), 2)).toBe(false);
  });
});
