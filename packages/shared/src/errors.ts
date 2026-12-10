// Turn any failed request into a translated message (review CON-05). The API's English sentence is never
// shown to users: each error code has a text in en, am and om (i18n "errors" section).
import { ApiError } from "./api-client";
import { en } from "./i18n/en";

const KNOWN = new Set(Object.keys(en.errors));

/** i18n key for an error: "errors.SLOT_TAKEN", or a general key by HTTP status, or the network message. */
export function errorKey(e: unknown): string {
  if (e instanceof ApiError) {
    if (KNOWN.has(e.code)) return `errors.${e.code}`;
    if (e.status === 401) return "errors.UNAUTHORIZED";
    if (e.status === 403) return "errors.FORBIDDEN";
    if (e.status === 404) return "errors.NOT_FOUND";
    if (e.status === 409) return "errors.CONFLICT";
    if (e.status === 413) return "errors.FILE_TOO_LARGE";
    if (e.status === 429) return "errors.RATE_LIMITED";
    if (e.status >= 500) return "errors.INTERNAL";
    return "errors.GENERIC";
  }
  // fetch failed, timed out, or the answer was not JSON: almost always the connection
  return "common.errorBody";
}

/** True when the request never got an answer (offline, timeout): offer "Try again". */
export function isNetworkError(e: unknown): boolean {
  return !(e instanceof ApiError);
}

/** Field names the API reported as invalid (VALIDATION_ERROR), for marking fields on a form. */
export function invalidFields(e: unknown): string[] {
  if (!(e instanceof ApiError) || e.code !== "VALIDATION_ERROR") return [];
  const d = e.details as { fieldErrors?: Record<string, string[] | undefined> } | undefined;
  return Object.entries(d?.fieldErrors ?? {})
    .filter(([, v]) => v && v.length > 0)
    .map(([k]) => k);
}
