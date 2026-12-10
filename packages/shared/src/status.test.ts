import { describe, expect, it } from "vitest";
import { en } from "./i18n/en";
import { STATUS_TONES, statusKey, statusTone } from "./status";

const lookup = (key: string): unknown =>
  key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);

describe("status table (CON-03)", () => {
  it("has a label for every status (the i18n parity test covers am and om)", () => {
    for (const [family, statuses] of Object.entries(STATUS_TONES)) {
      for (const status of Object.keys(statuses)) {
        expect(
          typeof lookup(statusKey(family as keyof typeof STATUS_TONES, status)),
          `${family}.${status}`,
        ).toBe("string");
      }
    }
  });
  it("falls back to neutral for an unknown status", () => {
    expect(statusTone("payout", "PAID")).toBe("success");
    expect(statusTone("payout", "SOMETHING_NEW")).toBe("neutral");
  });
});
