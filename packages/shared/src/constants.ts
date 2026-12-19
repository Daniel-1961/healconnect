// Shared enums and constants. Values match the Prisma enums in apps/api/prisma/schema.prisma.

export const ROLES = [
  "CLIENT",
  "PROFESSIONAL",
  "SUPPORT_AGENT",
  "ADMIN",
  "SUPER_ADMIN",
  "FACILITY_ADMIN",
  "SPONSOR",
  "ORG_MANAGER",
] as const;
export type Role = (typeof ROLES)[number];

// SRS section 3: professional types. Only psychiatrists can prescribe.
export const PROFESSIONAL_TYPES = [
  "PSYCHIATRIST",
  "CLINICAL_PSYCHOLOGIST",
  "COUNSELOR",
  "PSYCHIATRIC_NURSE",
  "SOCIAL_WORKER",
] as const;
export type ProfessionalType = (typeof PROFESSIONAL_TYPES)[number];
export const canPrescribe = (t: ProfessionalType): boolean => t === "PSYCHIATRIST";

// When a session can be joined (FR-14): from 10 minutes before the start until 15 minutes after the end.
// The API enforces it; the screens use the same numbers to show and hide Join.
export const JOIN_EARLY_MINUTES = 10;
export const GRACE_AFTER_END_MINUTES = 15;
export function joinWindow(b: { startsAt: string | Date; endsAt: string | Date }) {
  return {
    opensAt: new Date(b.startsAt).getTime() - JOIN_EARLY_MINUTES * 60_000,
    closesAt: new Date(b.endsAt).getTime() + GRACE_AFTER_END_MINUTES * 60_000,
  };
}

// Smallest payout a professional can ask for (the payout form and the API use the same number)
export const MIN_PAYOUT_ETB = 100;

// Client document uploads: the same limits as the API (10 MB; PDF, JPEG, PNG), checked before sending
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const CLIENT_UPLOAD_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

// FR-13: session types
export const SESSION_TYPES = ["VIDEO", "VOICE", "CHAT", "PHONE", "IN_PERSON"] as const;
export type SessionType = (typeof SESSION_TYPES)[number];

export const BOOKING_STATUSES = [
  "HELD",
  "PENDING_ACCEPT",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "REFUNDED",
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

// SRS 12.5 payment statuses
export const PAYMENT_STATUSES = [
  "PENDING",
  "SUCCESSFUL",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PROFESSIONAL_STATUSES = [
  "DRAFT",
  "PENDING_REVIEW",
  "NEEDS_INFO",
  "APPROVED",
  "REJECTED",
  "SUSPENDED",
] as const;
export type ProfessionalStatus = (typeof PROFESSIONAL_STATUSES)[number];

export const CURRENCIES = ["ETB", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const LANGUAGES = [
  { code: "am", name: "Amharic", native: "አማርኛ" },
  { code: "om", name: "Afaan Oromo", native: "Afaan Oromoo" },
  { code: "en", name: "English", native: "English" },
  { code: "ti", name: "Tigrinya", native: "ትግርኛ" },
  { code: "so", name: "Somali", native: "Soomaali" },
] as const;

export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code);

export const UI_LOCALES = ["en", "am", "om"] as const;
export type UiLocale = (typeof UI_LOCALES)[number];

export const CITIES = [
  "Addis Ababa",
  "Adama",
  "Bahir Dar",
  "Hawassa",
  "Mekelle",
  "Dire Dawa",
  "Gondar",
  "Jimma",
  "Dessie",
  "Harar",
  "Bishoftu",
  "Arba Minch",
] as const;

export const GENDERS = ["FEMALE", "MALE"] as const;
export type Gender = (typeof GENDERS)[number];

export const MAIN_CONCERNS = [
  "anxiety",
  "depression",
  "stress",
  "relationship",
  "trauma",
  "grief",
  "addiction",
  "sleep",
  "other",
] as const;
export type MainConcern = (typeof MAIN_CONCERNS)[number];

export const TIMEZONE_ADDIS = "Africa/Addis_Ababa";
export const SLOT_HOLD_MINUTES = 15; // FR-13
export const MANUAL_ACCEPT_HOURS = 12; // Prompt 7
export const DISCREET_PAYMENT_DESCRIPTION = "HealConnect appointment"; // FR-16

// Choice lists for forms (CON-11, CON-12): screens import these instead of keeping their own copies.
export const FAMILY_RELATIONSHIPS = ["CHILD", "PARENT", "SPOUSE", "SIBLING", "RELATIVE", "OTHER"] as const;
/** Document kinds a client can upload (the others are professional application files). */
export const CLIENT_DOCUMENT_KINDS = ["DIAGNOSIS", "PRESCRIPTION", "LAB_RESULT", "OTHER"] as const;
export const PAYOUT_METHODS = ["TELEBIRR", "BANK"] as const;
/** Files an organization sends with its application (docs/organizations-plan.md, O1). Any kind proves legality. */
export const ORG_DOCUMENT_KINDS = ["ORG_LICENSE", "ORG_REGISTRATION", "ORG_OTHER"] as const;
export type OrgDocumentKind = (typeof ORG_DOCUMENT_KINDS)[number];
/** Most files one organization can keep with its application. */
export const ORG_MAX_DOCUMENTS = 10;
/** Organizations offer online sessions only (no address of their own). */
export const ORG_SESSION_TYPES = ["VIDEO", "VOICE", "CHAT", "PHONE"] as const;
export type OrgSessionType = (typeof ORG_SESSION_TYPES)[number];
export const ORG_DURATIONS = [30, 50, 60, 90] as const;
/** Stage O5: the manager confirms or moves a held member within this many hours of payment... */
export const ORG_ASSIGN_HOURS = 12;
/** ...and at the latest this many minutes before the start; after that the held member is confirmed. */
export const ORG_ASSIGN_BEFORE_MINUTES = 60;

export const REVIEW_TAGS = ["good_listener", "on_time", "explains_clearly", "made_me_feel_safe"] as const;
