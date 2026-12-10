import { describe, expect, it } from "vitest";
import { ApiError } from "./api-client";
import { errorKey, invalidFields } from "./errors";
import { am, om } from "./i18n";

describe("errorKey (CON-05)", () => {
  it("maps known codes, statuses and network failures to translated keys", () => {
    expect(errorKey(new ApiError(409, "SLOT_TAKEN", "Someone just booked"))).toBe("errors.SLOT_TAKEN");
    expect(errorKey(new ApiError(400, "SOMETHING_NEW", "x"))).toBe("errors.GENERIC");
    expect(errorKey(new ApiError(503, "WHATEVER", "x"))).toBe("errors.INTERNAL");
    expect(errorKey(new TypeError("Failed to fetch"))).toBe("common.errorBody");
  });
  it("has every error text in Amharic and Afaan Oromo", () => {
    for (const k of Object.keys(am.errors)) expect(om.errors[k as keyof typeof om.errors]).toBeTruthy();
  });
  it("lists invalid fields from a validation error", () => {
    const e = new ApiError(400, "VALIDATION_ERROR", "x", { fieldErrors: { bio: ["too short"], city: [] } });
    expect(invalidFields(e)).toEqual(["bio"]);
  });
});
