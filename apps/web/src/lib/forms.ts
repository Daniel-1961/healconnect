import { ApiError } from "@healconnect/shared";
import type { TFunction } from "i18next";
import type { FieldError } from "react-hook-form";

const FIELD_KEYS: Record<string, string> = {
  phone: "validation.phone",
  email: "validation.email",
  password: "validation.password",
  code: "validation.otp",
  nickname: "validation.nickname",
  consent: "validation.consent",
};

/** Translate a form error. Known fields use plain translated text; others use "please fill this in". */
export function fieldError(t: TFunction, name: string, err?: FieldError): string | undefined {
  if (!err) return undefined;
  return t(FIELD_KEYS[name] ?? "validation.required");
}

/** Message for an API error. Server messages are already plain and short. */
export function apiErrorMessage(t: TFunction, e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return t("common.errorBody");
}
