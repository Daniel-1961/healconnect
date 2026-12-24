import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
  process.env.JWT_ACCESS_SECRET ??= "test-access-secret-value";
  process.env.JWT_REFRESH_SECRET ??= "test-refresh-secret-value";
});

import { isPublic } from "./calendar.service";

const now = new Date("2026-12-19T12:00:00Z");
const future = new Date("2027-01-19T12:00:00Z");
const past = new Date("2026-11-19T12:00:00Z");

const baseOrg = {
  id: "00000000-0000-0000-0000-000000000001",
  slug: "selam-mind-collective",
  name: "Selam Mind Collective",
  description: null,
  languages: ["am", "en"],
  phone: null,
  email: null,
  ownerProfessionalId: "00000000-0000-0000-0000-000000000002",
  status: "APPROVED" as const,
  rejectionReason: null,
  submittedAt: past,
  approvedAt: past,
  isLive: true,
  payoutMethod: null,
  payoutAccountName: null,
  payoutAccountNumberMasked: null,
  payoutAccountNumberEncrypted: null,
  payoutBankName: null,
  payoutBankCode: null,
  payoutAccountChangedAt: null,
  planId: null,
  customMonthlyPriceEtb: null,
  paidUntil: future,
  pausedAt: null,
  liveAt: past,
  ratingAvg: 4.9,
  ratingCount: 2,
  createdAt: past,
  updatedAt: past,
};

describe("organization public visibility (isPublic)", () => {
  it("allows only approved, live, unpaused, paid organizations", () => {
    expect(isPublic(baseOrg, now)).toBe(true);
  });

  it("excludes all non-approved statuses", () => {
    for (const status of ["DRAFT", "PENDING_REVIEW", "NEEDS_INFO", "REJECTED", "SUSPENDED"] as const) {
      expect(isPublic({ ...baseOrg, status }, now)).toBe(false);
    }
  });

  it("excludes approved organizations that are not live, paused, or expired", () => {
    expect(isPublic({ ...baseOrg, isLive: false }, now)).toBe(false);
    expect(isPublic({ ...baseOrg, pausedAt: past }, now)).toBe(false);
    expect(isPublic({ ...baseOrg, paidUntil: null }, now)).toBe(false);
    expect(isPublic({ ...baseOrg, paidUntil: past }, now)).toBe(false);
  });
});
