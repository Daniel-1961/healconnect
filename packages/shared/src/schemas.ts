// Zod schemas shared by API (validation) and clients (forms). One source of truth.
import { z } from "zod";
import {
  CURRENCIES,
  GENDERS,
  LANGUAGE_CODES,
  MAIN_CONCERNS,
  ORG_DURATIONS,
  ORG_SESSION_TYPES,
  MIN_PAYOUT_ETB,
  PROFESSIONAL_TYPES,
  REVIEW_TAGS,
  SESSION_TYPES,
  UI_LOCALES,
} from "./constants";
import { normalizePhone } from "./format";

/** IANA time zone name such as "Africa/Addis_Ababa" or "America/New_York" (WEB-04). */
export const timezoneSchema = z
  .string()
  .max(60)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone");

// E.164 phone. Ethiopian numbers +2519XXXXXXXX / +2517XXXXXXXX; diaspora numbers allowed (FR-26).
// Local forms ("0911 23 45 67") are accepted and stored in international form (CON-13).
export const phoneSchema = z
  .string()
  .transform(normalizePhone)
  .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, "Use international format, for example +251911234567"));

export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(128)
  .regex(/[A-Za-z]/, "Add a letter")
  .regex(/\d/, "Add a number");

// ---------- Auth (FR-08, FR-12, FR-16) ----------
export const otpRequestSchema = z.object({
  phone: phoneSchema,
  purpose: z.enum(["LOGIN", "SIGNUP"]).default("LOGIN"),
});
export const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
  // Used only on sign-up
  nickname: z.string().trim().min(2).max(40).optional(),
  fullName: z.string().trim().min(2).max(100).optional(),
  language: z.enum(UI_LOCALES).optional(),
  consent: z.boolean().optional(),
});

export const emailSignupSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: passwordSchema,
  nickname: z.string().trim().min(2, "At least 2 characters").max(40),
  fullName: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  isAnonymous: z.boolean().default(true),
  language: z.enum(UI_LOCALES).default("en"),
  timezone: timezoneSchema.optional(),
  consent: z.literal(true, { errorMap: () => ({ message: "Please accept to continue" }) }),
});

export const emailLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1, "Enter your password"),
  totp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});

export const professionalSignupSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: passwordSchema,
  fullName: z.string().trim().min(2).max(100),
  phone: phoneSchema,
  consent: z.literal(true),
});

export const passwordResetRequestSchema = z.object({ email: z.string().trim().toLowerCase().email() });
export const passwordResetSchema = z.object({ token: z.string().min(20), password: passwordSchema });

export const googleLoginSchema = z.object({
  idToken: z.string().min(10),
  timezone: timezoneSchema.optional(),
});

// ---------- Client profile ----------
export const clientProfileSchema = z.object({
  nickname: z.string().trim().min(2).max(40),
  fullName: z.string().trim().max(100).optional().nullable(),
  isAnonymous: z.boolean(),
  language: z.enum(UI_LOCALES),
  city: z.string().trim().max(60).optional().nullable(),
  timezone: timezoneSchema.optional(),
  shareRealNameByDefault: z.boolean().optional(),
});

export const familyMemberSchema = z.object({
  name: z.string().trim().min(2).max(80),
  relationship: z.enum(["CHILD", "PARENT", "SPOUSE", "SIBLING", "RELATIVE", "OTHER"]),
  birthYear: z.number().int().min(1900).max(new Date().getFullYear()).optional().nullable(),
  notes: z.string().max(300).optional().nullable(),
});

// ---------- Discovery (FR-02, FR-03) ----------
const csv = <T extends [string, ...string[]]>(values: T) =>
  z
    .union([z.array(z.enum(values)), z.string()])
    .optional()
    .transform((v) => {
      if (v === undefined) return undefined;
      const arr = Array.isArray(v) ? v : v.split(",").filter(Boolean);
      return arr.filter((x): x is T[number] => (values as readonly string[]).includes(x));
    });

const boolish = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
  .optional()
  .transform((v) => (v === undefined ? undefined : v === true || v === "true" || v === "1"));

export const professionalSearchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  type: csv([...PROFESSIONAL_TYPES]),
  specialization: z.string().max(200).optional(), // slug list "anxiety,depression"
  city: z.string().max(60).optional(),
  sessionType: csv([...SESSION_TYPES]),
  language: z.string().max(40).optional(), // "am,om"
  gender: z.enum(GENDERS).optional(),
  currency: z.enum(CURRENCIES).default("ETB"),
  minFee: z.coerce.number().min(0).optional(),
  maxFee: z.coerce.number().min(0).optional(),
  availableToday: boolish,
  minRating: z.coerce.number().min(0).max(5).optional(),
  acceptsAbroad: boolish,
  /** Only professionals in this sponsor programme (SES-13) */
  program: z.string().uuid().optional(),
  sort: z.enum(["best", "price_asc", "price_desc", "rating", "next_available"]).default("best"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type ProfessionalSearch = z.infer<typeof professionalSearchSchema>;

// ---------- Professional onboarding (FR-11, FR-21) ----------
export const feeSchema = z.object({
  sessionType: z.enum(SESSION_TYPES),
  durationMinutes: z
    .number()
    .int()
    .refine((v) => [30, 50, 60, 90].includes(v), "30, 50, 60 or 90 minutes"),
  // CON-06: a session always has an ETB price. USD 0 means "not offered in USD", never "free".
  priceEtb: z.number().int().min(1, "Enter a price").max(100000),
  priceUsd: z.number().int().min(0).max(2000),
});

export const weeklyHourSchema = z
  .object({
    weekday: z.number().int().min(0).max(6), // 0 = Sunday
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .refine((v) => v.startTime < v.endTime, { message: "End must be after start", path: ["endTime"] });

/** True if two blocks on the same weekday overlap (or repeat). Times are "HH:MM", so text order is time order. */
export function hoursOverlap(hours: { weekday: number; startTime: string; endTime: string }[]): boolean {
  const sorted = [...hours].sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
  return sorted.some(
    (b, i) => i > 0 && sorted[i - 1]!.weekday === b.weekday && b.startTime < sorted[i - 1]!.endTime,
  );
}

export const onboardingSchema = z.object({
  personal: z
    .object({
      fullName: z.string().trim().min(2).max(100),
      title: z.string().trim().max(40).optional(),
      gender: z.enum(GENDERS),
      city: z.string().trim().min(2).max(60),
      phone: phoneSchema,
    })
    .partial()
    .optional(),
  professionalType: z.enum(PROFESSIONAL_TYPES).optional(),
  qualifications: z
    .array(
      z.object({
        degree: z.string().min(2).max(120),
        institution: z.string().min(2).max(120),
        year: z.number().int().min(1960).max(2100),
      }),
    )
    .max(10)
    .optional(),
  license: z
    .object({
      number: z.string().trim().min(3).max(60),
      issuedBy: z.string().trim().min(2).max(120),
      expiresAt: z.string().optional(),
    })
    .optional(),
  specializations: z.array(z.string()).max(12).optional(),
  languages: z.array(z.string().length(2)).max(6).optional(),
  yearsExperience: z.number().int().min(0).max(60).optional(),
  bio: z.string().trim().max(1500).optional(),
  fees: z.array(feeSchema).max(20).optional(),
  sessionTypes: z.array(z.enum(SESSION_TYPES)).optional(),
  weeklyHours: z.array(weeklyHourSchema).max(50).optional(),
  freeFollowUpDays: z.number().int().min(0).max(60).optional(),
  allowContactUnlock: z.boolean().optional(),
  acceptsAbroad: z.boolean().optional(),
  instantBooking: z.boolean().optional(),
  clinicAddress: z.string().max(200).optional(),
  clinicPhone: phoneSchema.optional(),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const timeOffSchema = z
  .object({
    startDate: z.string().date(),
    endDate: z.string().date(),
    reason: z.string().max(120).optional(),
  })
  .refine((v) => v.startDate <= v.endDate, { message: "End must be after start", path: ["endDate"] });

// ---------- Booking (FR-13) ----------
export const slotsQuerySchema = z.object({
  from: z.string().date(),
  days: z.coerce.number().int().min(1).max(31).default(7),
  durationMinutes: z.coerce.number().int().default(50),
  facilityId: z.string().uuid().optional(), // FR-23: use the facility's OPD hours
});

export const createBookingSchema = z.object({
  professionalId: z.string().uuid(),
  sessionType: z.enum(SESSION_TYPES),
  durationMinutes: z.number().int(),
  startsAt: z.string().datetime(),
  currency: z.enum(CURRENCIES).default("ETB"),
  familyMemberId: z.string().uuid().optional(),
  shareRealName: z.boolean().default(false),
  isFollowUp: z.boolean().default(false),
  secondOpinion: z.boolean().default(false), // FR-19: professional reviews shared documents
  packageId: z.string().uuid().optional(),
  facilityId: z.string().uuid().optional(), // FR-23: partner facility
  sponsorshipId: z.string().uuid().optional(), // Prompt 20: approved sponsorship
  discountCode: z.string().trim().min(3).max(40).optional(), // Prompt 20: promo code
  clientNote: z.string().max(500).optional(),
});

export const rescheduleSchema = z.object({ startsAt: z.string().datetime() });
export const cancelSchema = z.object({ reason: z.string().max(300).optional() });

// ---------- Payments (FR-06) ----------
export const startPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  provider: z.enum(["CHAPA", "ARIFPAY", "MOCK"]).optional(),
  returnUrl: z.string().url().optional(),
});

/** A payout goes to the saved payout account; only the amount is asked each time. */
export const payoutRequestSchema = z.object({
  amountEtb: z.number().int().min(MIN_PAYOUT_ETB),
});
/**
 * The saved payout account. The bank or wallet comes from Chapa's list (GET /payout-banks), so payouts can
 * be sent automatically. A wallet (telebirr, CBE Birr…) is the phone number; a bank is the account number.
 */
export const payoutAccountSchema = z.object({
  bankCode: z.string().trim().min(1).max(20),
  accountName: z.string().trim().min(2).max(100),
  accountNumber: z.string().trim().min(4).max(40),
});

// ---------- Organizations (docs/organizations-plan.md, O1) ----------
export const orgPayoutSchema = z.object({
  method: z.enum(["BANK", "TELEBIRR"]),
  accountName: z.string().trim().min(2).max(100),
  accountNumber: z.string().trim().min(4).max(40),
  bankName: z.string().trim().max(80).optional(),
});
/**
 * Application details. Every field is optional while it is a draft ("save and continue later");
 * submitting checks that the required ones are there (see orgMissing).
 */
export const orgDetailsSchema = z.object({
  name: z.string().trim().min(3, "At least 3 characters").max(120).optional(),
  description: z
    .string()
    .trim()
    .min(50, "At least 50 characters")
    .max(1500, "At most 1500 characters")
    .optional(),
  languages: z
    .array(z.enum(LANGUAGE_CODES as unknown as [string, ...string[]]))
    .min(1)
    .max(6)
    .optional(),
  phone: phoneSchema.optional(),
  email: z.string().trim().toLowerCase().email().max(120).optional(),
  payout: orgPayoutSchema.optional(),
});
export type OrgDetailsInput = z.infer<typeof orgDetailsSchema>;

/** Invite a professional by their login email or their profile link (…/professionals/<slug>). */
export const orgMemberInviteSchema = z.object({ who: z.string().trim().min(3).max(300) });
export const orgManagerInviteSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email().max(200),
});
export const orgInviteAcceptSchema = z.object({
  name: z.string().trim().min(2).max(80),
  password: passwordSchema,
  language: z.enum(["en", "am", "om"]).optional(),
});
export type OrgMemberInviteInput = z.infer<typeof orgMemberInviteSchema>;
export type OrgManagerInviteInput = z.infer<typeof orgManagerInviteSchema>;
export type OrgInviteAcceptInput = z.infer<typeof orgInviteAcceptSchema>;

// ---------- Organization subscriptions (stage O3) ----------
export const subscriptionPlanSchema = z.object({
  name: z.string().trim().min(2).max(60),
  monthlyPriceEtb: z.number().int().min(0).max(1_000_000),
  memberLimit: z.number().int().min(1).max(1000).nullable().optional(),
  isActive: z.boolean().optional(),
});
export const orgSubscriptionSettingsSchema = z.object({
  planId: z.string().uuid().nullable(),
  customMonthlyPriceEtb: z.number().int().min(0).max(1_000_000).nullable().optional(),
});
export const invoiceNoteSchema = z.object({ note: z.string().trim().min(3).max(300) });
export type SubscriptionPlanInput = z.infer<typeof subscriptionPlanSchema>;
export type OrgSubscriptionSettingsInput = z.infer<typeof orgSubscriptionSettingsSchema>;

// ---------- Organization calendar, prices, public pages (stage O4) ----------
export const orgShiftsSchema = z
  .object({ shifts: z.array(weeklyHourSchema).max(28) })
  .refine((v) => !hoursOverlap(v.shifts), { message: "Shifts on the same day overlap", path: ["shifts"] });
export const orgClosureSchema = timeOffSchema;
export const orgFeeSchema = z.object({
  sessionType: z.enum(ORG_SESSION_TYPES),
  durationMinutes: z
    .number()
    .int()
    .refine((v) => (ORG_DURATIONS as readonly number[]).includes(v), "30, 50, 60 or 90 minutes"),
  priceEtb: z.number().int().min(1, "Enter a price").max(100000),
});
export const orgFeesSchema = z
  .object({ fees: z.array(orgFeeSchema).max(16) })
  .refine((v) => new Set(v.fees.map((f) => `${f.sessionType}-${f.durationMinutes}`)).size === v.fees.length, {
    message: "Each session type and length once",
    path: ["fees"],
  });
export const orgSearchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  language: z.string().max(50).optional(),
  sessionType: z.string().max(60).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  sort: z.enum(["best", "price_asc", "price_desc", "rating"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12),
});
export type OrgFeeInput = z.infer<typeof orgFeeSchema>;

/** Stage O5: a client books an organization. Online only, ETB only, no codes, packages or sponsorships. */
export const orgBookingSchema = z.object({
  sessionType: z.enum(ORG_SESSION_TYPES),
  durationMinutes: z.number().int(),
  startsAt: z.string().datetime(),
  familyMemberId: z.string().uuid().optional(),
  shareRealName: z.boolean().default(false),
  clientNote: z.string().max(500).optional(),
});
export type OrgBookingInput = z.infer<typeof orgBookingSchema>;
/** The organization cancels: a reason is required, the client gets a full refund. */
export const orgCancelSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export const orgReassignSchema = z.object({ professionalId: z.string().uuid() });
/** Stage O6: the owner asks for a payout to the organization's account. */
export const orgPayoutRequestSchema = z.object({ amountEtb: z.number().int().min(MIN_PAYOUT_ETB) });
export const orgReviewReplySchema = z.object({ reply: z.string().trim().min(2).max(500) });

// ---------- Matching (FR-15) ----------
export const matchingAnswersSchema = z.object({
  mainConcern: z.enum(MAIN_CONCERNS),
  duration: z.enum(["weeks", "months", "year_plus"]),
  language: z.string().length(2),
  genderPreference: z.enum(["FEMALE", "MALE", "ANY"]),
  budgetMax: z.number().int().min(0),
  currency: z.enum(CURRENCIES),
  sessionType: z.enum(SESSION_TYPES),
  city: z.string().max(60).optional(),
  openToMedication: z.enum(["yes", "no", "not_sure"]),
  // Safety screen (never blocks booking)
  thoughtsOfHarm: z.enum(["no", "sometimes", "often"]).default("no"),
  dailyLifeImpact: z.enum(["little", "some", "a_lot"]).default("some"),
});
export type MatchingAnswers = z.infer<typeof matchingAnswersSchema>;

// ---------- Reviews (FR-24) ----------
export const reviewSchema = z.object({
  sessionId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  text: z.string().trim().max(600).optional(),
  tags: z.array(z.enum(REVIEW_TAGS)).max(4).default([]),
  isAnonymous: z.boolean().default(true),
});

// ---------- Session (FR-14, FR-20) ----------
export const sessionNoteSchema = z.object({ body: z.string().min(1).max(10000) });
export const chatMessageSchema = z.object({ body: z.string().trim().min(1).max(4000) });

export const prescriptionSchema = z.object({
  sessionId: z.string().uuid(),
  items: z
    .array(
      z.object({
        medicine: z.string().min(2).max(120),
        dose: z.string().min(1).max(60),
        frequency: z.string().min(1).max(60),
        durationDays: z.number().int().min(1).max(365),
      }),
    )
    .min(1)
    .max(10),
  notes: z.string().max(1000).optional(),
});

// ---------- Support (FR-18, FR-25) ----------
export const supportTicketSchema = z.object({
  subject: z.string().min(3).max(120),
  body: z.string().min(1).max(4000),
  isCrisis: z.boolean().default(false),
  callerPhone: phoneSchema.optional(),
});
