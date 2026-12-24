// HealConnect database schema (SRS v2.0 sections 3, 4, 5, 7) - Drizzle ORM, PostgreSQL 16.
// Covers MVP, Phase 2 and Phase 3 so later phases need no big migrations.
// Columns are camelCase in TS and snake_case in the database (casing: "snake_case").
// Money: whole ETB / whole USD as integer (fees are whole numbers; commission is rounded).
// Columns ending in "Encrypted" hold AES-256-GCM ciphertext (src/lib/crypto.ts) = encrypted at rest.
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid().primaryKey().defaultRandom();
const ts = () => timestamp({ withTimezone: true, mode: "date" });
const createdAt = () => ts().notNull().defaultNow();
const updatedAt = () =>
  ts()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ======================= ENUMS =======================
export const roleEnum = pgEnum("role", [
  "CLIENT",
  "PROFESSIONAL",
  "SUPPORT_AGENT",
  "ADMIN",
  "SUPER_ADMIN",
  "FACILITY_ADMIN",
  "SPONSOR",
  "ORG_MANAGER", // runs an organization for its owner; not a professional
]);
export const professionalTypeEnum = pgEnum("professional_type", [
  "PSYCHIATRIST",
  "CLINICAL_PSYCHOLOGIST",
  "COUNSELOR",
  "PSYCHIATRIC_NURSE",
  "SOCIAL_WORKER",
]);
export const professionalStatusEnum = pgEnum("professional_status", [
  "DRAFT",
  "PENDING_REVIEW",
  "NEEDS_INFO",
  "APPROVED",
  "REJECTED",
  "SUSPENDED",
]);
export const genderEnum = pgEnum("gender", ["FEMALE", "MALE"]);
export const sessionTypeEnum = pgEnum("session_type", ["VIDEO", "VOICE", "CHAT", "PHONE", "IN_PERSON"]);
export const bookingStatusEnum = pgEnum("booking_status", [
  "HELD",
  "PENDING_ACCEPT",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "REFUNDED",
]);
export const bookingKindEnum = pgEnum("booking_kind", [
  "STANDARD",
  "FOLLOW_UP",
  "SECOND_OPINION",
  "PACKAGE",
  "SPONSORED",
]);
// SRS 12.5
export const paymentStatusEnum = pgEnum("payment_status", [
  "PENDING",
  "SUCCESSFUL",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);
export const currencyEnum = pgEnum("currency", ["ETB", "USD"]);
export const providerCodeEnum = pgEnum("payment_provider_code", [
  "CHAPA",
  "ARIFPAY",
  "MOCK",
  "SPONSOR",
  "FREE",
]);
export const otpPurposeEnum = pgEnum("otp_purpose", ["LOGIN", "SIGNUP"]);
export const familyRelationshipEnum = pgEnum("family_relationship", [
  "CHILD",
  "PARENT",
  "SPOUSE",
  "SIBLING",
  "RELATIVE",
  "OTHER",
]);
export const sessionStatusEnum = pgEnum("session_status", ["SCHEDULED", "WAITING", "LIVE", "ENDED"]);
export const messageKindEnum = pgEnum("message_kind", ["TEXT", "VOICE", "SYSTEM"]);
export const documentKindEnum = pgEnum("document_kind", [
  "LICENSE",
  "ID_CARD",
  "DEGREE",
  "PHOTO",
  "DIAGNOSIS",
  "PRESCRIPTION",
  "LAB_RESULT",
  "OTHER",
  // Organization application files (organizations plan, O1)
  "ORG_LICENSE",
  "ORG_REGISTRATION",
  "ORG_OTHER",
]);
export const orgStaffRoleEnum = pgEnum("org_staff_role", ["OWNER", "MANAGER"]);
/** Stage O5: who sees an organization booking. PROVISIONAL = a member is held for the time, not yet told. */
export const orgAssignmentEnum = pgEnum("org_assignment", ["PROVISIONAL", "CONFIRMED"]);
export const invoiceStatusEnum = pgEnum("invoice_status", ["OPEN", "PAID", "WAIVED"]);
export const orgMemberStatusEnum = pgEnum("org_member_status", [
  "INVITED",
  "ACTIVE",
  "DECLINED",
  "LEFT",
  "REMOVED",
]);
export const scanStatusEnum = pgEnum("scan_status", ["PENDING", "CLEAN", "INFECTED"]);
export const prescriptionStatusEnum = pgEnum("prescription_status", ["ISSUED", "CANCELLED"]);
export const reviewStatusEnum = pgEnum("review_status", ["PENDING", "APPROVED", "REJECTED"]);
export const notificationChannelEnum = pgEnum("notification_channel", [
  "SMS",
  "EMAIL",
  "WEB_PUSH",
  "MOBILE_PUSH",
  "IN_APP",
]);
export const deliveryStatusEnum = pgEnum("delivery_status", ["QUEUED", "SENT", "FAILED", "SKIPPED"]);
// FAILED: the provider refused or errored; the admin sees the reason and can retry.
export const refundStatusEnum = pgEnum("refund_status", [
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "PROCESSED",
  "FAILED",
]);
export const ledgerTypeEnum = pgEnum("ledger_type", [
  "SESSION_EARNING",
  "PAYOUT",
  "ADJUSTMENT",
  "REFUND_REVERSAL",
  "SUBSCRIPTION", // stage O6: an organization's monthly invoice paid from its balance
]);
export const payoutMethodEnum = pgEnum("payout_method", ["BANK", "TELEBIRR"]);
// PROCESSING: sent through Chapa, waiting for its answer. FAILED: Chapa refused it; the money went back.
export const payoutStatusEnum = pgEnum("payout_status", [
  "REQUESTED",
  "APPROVED",
  "PAID",
  "REJECTED",
  "PROCESSING",
  "FAILED",
]);
export const contactAccessKindEnum = pgEnum("contact_access_kind", ["CLINIC", "PERSONAL"]);
export const verificationDecisionEnum = pgEnum("verification_decision", [
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "NEEDS_INFO",
  "SUSPENDED",
  "REACTIVATED",
]);
export const ticketStatusEnum = pgEnum("ticket_status", [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_CLIENT",
  "ESCALATED",
  "RESOLVED",
  "CLOSED",
]);
export const ticketPriorityEnum = pgEnum("ticket_priority", ["LOW", "NORMAL", "HIGH", "CRISIS"]);
export const callDirectionEnum = pgEnum("call_direction", ["INBOUND", "OUTBOUND", "BRIDGED"]);
export const contentKindEnum = pgEnum("content_kind", ["ARTICLE", "VIDEO"]);
export const contentStatusEnum = pgEnum("content_status", ["DRAFT", "PUBLISHED", "ARCHIVED"]);
export const sponsorKindEnum = pgEnum("sponsor_kind", ["NGO", "COMPANY", "DONOR"]);
export const applicationStatusEnum = pgEnum("application_status", ["PENDING", "APPROVED", "REJECTED"]);

// ======================= USERS AND AUTH (FR-08, FR-12) =======================
export const users = pgTable(
  "users",
  {
    id: id(),
    role: roleEnum().notNull(),
    email: text().unique(),
    phone: text().unique(),
    passwordHash: text(),
    googleId: text().unique(),
    language: text().notNull().default("en"),
    twoFactorSecretEncrypted: text(), // encrypted TOTP secret
    twoFactorEnabled: boolean().notNull().default(false),
    isActive: boolean().notNull().default(true),
    lastLoginAt: ts(),
    deletedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.role)],
);

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text().notNull().unique(),
    family: uuid().notNull(), // rotation family: on reuse, revoke the whole family
    userAgent: text(),
    expiresAt: ts().notNull(),
    revokedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

export const otpCodes = pgTable(
  "otp_codes",
  {
    id: id(),
    phone: text().notNull(),
    codeHash: text().notNull(),
    purpose: otpPurposeEnum().notNull(),
    attempts: integer().notNull().default(0),
    expiresAt: ts().notNull(),
    consumedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.phone, t.createdAt)],
);

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text().notNull().unique(),
  expiresAt: ts().notNull(),
  usedAt: ts(),
  createdAt: createdAt(),
});

// ======================= CLIENTS (FR-12, FR-16, FR-26) =======================
export const clients = pgTable("clients", {
  id: id(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  nickname: text().notNull(),
  fullName: text(), // hidden by default (FR-16)
  isAnonymous: boolean().notNull().default(true),
  shareRealNameByDefault: boolean().notNull().default(false),
  city: text(),
  country: text().notNull().default("ET"),
  timezone: text().notNull().default("Africa/Addis_Ababa"),
  consentAt: ts(),
  createdByAgentId: uuid(), // call center created (FR-18)
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const familyMembers = pgTable("family_members", {
  id: id(),
  clientId: uuid()
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  name: text().notNull(),
  relationship: familyRelationshipEnum().notNull(),
  birthYear: integer(),
  notes: text(),
  createdAt: createdAt(),
});

// ======================= PROFESSIONALS (FR-02..05, FR-10, FR-11, FR-21) =======================
/** Reference table with translated names; "type" matches the professional_type enum. */
export const professionalTypes = pgTable("professional_types", {
  type: professionalTypeEnum().primaryKey(),
  nameEn: text().notNull(),
  nameAm: text().notNull(),
  nameOm: text().notNull(),
  canPrescribe: boolean().notNull().default(false),
  description: text(),
  sortOrder: integer().notNull().default(0),
});

export const professionals = pgTable(
  "professionals",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    slug: text().notNull().unique(),
    fullName: text().notNull(),
    title: text(),
    gender: genderEnum().notNull().default("FEMALE"),
    city: text().notNull().default("Addis Ababa"),
    type: professionalTypeEnum().notNull().default("COUNSELOR"),
    status: professionalStatusEnum().notNull().default("DRAFT"),
    isActive: boolean().notNull().default(true),
    bio: text(),
    yearsExperience: integer().notNull().default(0),
    photoUrl: text(),
    introVideoUrl: text(),
    sessionTypes: sessionTypeEnum()
      .array()
      .notNull()
      .default(sql`'{}'`),
    freeFollowUpDays: integer().notNull().default(0),
    allowContactUnlock: boolean().notNull().default(false),
    acceptsAbroad: boolean().notNull().default(false),
    instantBooking: boolean().notNull().default(true),
    personalPhone: text(), // never shown except via contact unlock (section 5)
    personalEmail: text(),
    clinicAddress: text(),
    clinicPhone: text(),
    // Denormalized for fast search and sort (updated on fee/review change)
    ratingAvg: doublePrecision().notNull().default(0),
    ratingCount: integer().notNull().default(0),
    fromPriceEtb: integer(),
    fromPriceUsd: integer(),
    onboardingStep: integer().notNull().default(0),
    submittedAt: ts(),
    approvedAt: ts(),
    rejectionReason: text(),
    // Pending changes to license or type wait here for admin review (Prompt 6)
    pendingChanges: jsonb(),
    // The saved payout account. The number is encrypted; only the masked form is shown again.
    payoutMethod: payoutMethodEnum(),
    payoutAccountName: text(),
    payoutAccountNumberMasked: text(),
    payoutAccountNumberEncrypted: text(),
    payoutBankName: text(),
    payoutBankCode: text(), // Chapa's bank id, for automatic transfers
    payoutAccountChangedAt: ts(), // automatic payouts wait 48 hours after a change
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.status, t.isActive),
    index().on(t.type),
    index().on(t.city),
    index().on(t.gender),
    index().on(t.fromPriceEtb),
    index().on(t.fromPriceUsd),
    index().on(t.ratingAvg),
    index().on(t.acceptsAbroad),
    index("professionals_full_name_trgm").using("gin", sql`${t.fullName} gin_trgm_ops`),
  ],
);

export const qualifications = pgTable("qualifications", {
  id: id(),
  professionalId: uuid()
    .notNull()
    .references(() => professionals.id, { onDelete: "cascade" }),
  degree: text().notNull(),
  institution: text().notNull(),
  year: integer().notNull(),
  documentId: uuid(),
});

export const licenses = pgTable("licenses", {
  id: id(),
  professionalId: uuid()
    .notNull()
    .references(() => professionals.id, { onDelete: "cascade" }),
  number: text().notNull(),
  issuedBy: text().notNull(),
  expiresAt: date({ mode: "string" }),
  documentId: uuid(),
  verifiedAt: ts(),
  createdAt: createdAt(),
});

export const specializations = pgTable("specializations", {
  id: id(),
  slug: text().notNull().unique(),
  nameEn: text().notNull(),
  nameAm: text().notNull(),
  nameOm: text().notNull(),
  description: text(),
  icon: text(),
  sortOrder: integer().notNull().default(0),
});

export const professionalSpecializations = pgTable(
  "professional_specializations",
  {
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    specializationId: uuid()
      .notNull()
      .references(() => specializations.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.professionalId, t.specializationId] }), index().on(t.specializationId)],
);

export const languages = pgTable("languages", {
  code: text().primaryKey(), // ISO 639-1: am, om, en, ti, so
  name: text().notNull(),
  nativeName: text().notNull(),
  uiSupported: boolean().notNull().default(false),
});

export const professionalLanguages = pgTable(
  "professional_languages",
  {
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    languageCode: text()
      .notNull()
      .references(() => languages.code),
  },
  (t) => [primaryKey({ columns: [t.professionalId, t.languageCode] }), index().on(t.languageCode)],
);

export const favoriteProfessionals = pgTable(
  "favorite_professionals",
  {
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.clientId, t.professionalId] })],
);

// ======================= SCHEDULING (FR-13) =======================
/** Weekly working hours in Africa/Addis_Ababa local time. */
export const availability = pgTable(
  "availability",
  {
    id: id(),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    weekday: integer().notNull(), // 0 = Sunday
    startTime: text().notNull(), // "09:00"
    endTime: text().notNull(), // "17:00"
  },
  (t) => [index().on(t.professionalId, t.weekday)],
);

export const timeOff = pgTable(
  "time_off",
  {
    id: id(),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    startDate: date({ mode: "string" }).notNull(),
    endDate: date({ mode: "string" }).notNull(),
    reason: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.professionalId, t.startDate)],
);

export const consultationFees = pgTable(
  "consultation_fees",
  {
    id: id(),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    sessionType: sessionTypeEnum().notNull(),
    durationMinutes: integer().notNull(),
    priceEtb: integer().notNull(),
    priceUsd: integer().notNull(),
  },
  (t) => [uniqueIndex().on(t.professionalId, t.sessionType, t.durationMinutes)],
);

export const consultationPackages = pgTable("consultation_packages", {
  id: id(),
  professionalId: uuid()
    .notNull()
    .references(() => professionals.id, { onDelete: "cascade" }),
  name: text().notNull(),
  sessionCount: integer().notNull(),
  sessionType: sessionTypeEnum().notNull(),
  durationMinutes: integer().notNull(),
  priceEtb: integer().notNull(),
  priceUsd: integer().notNull(),
  isActive: boolean().notNull().default(true),
});

export const clientPackages = pgTable("client_packages", {
  id: id(),
  clientId: uuid()
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  packageId: uuid()
    .notNull()
    .references(() => consultationPackages.id),
  sessionsRemaining: integer().notNull(),
  paid: boolean().notNull().default(false),
  createdAt: createdAt(),
});

// ======================= PARTNERS (FR-23) — declared early, bookings reference it =======================
export const partnerFacilities = pgTable("partner_facilities", {
  id: id(),
  slug: text().notNull().unique(),
  name: text().notNull(),
  logoUrl: text(),
  address: text().notNull(),
  city: text().notNull(),
  latitude: doublePrecision(),
  longitude: doublePrecision(),
  phone: text().notNull(),
  services: text()
    .array()
    .notNull()
    .default(sql`'{}'`),
  openingHours: jsonb().$type<Record<string, string>>(),
  isInternational: boolean().notNull().default(false),
  offersVideoFollowUp: boolean().notNull().default(false),
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
});

// ======================= ORGANIZATIONS =======================
/** Monthly subscription plans for organizations, made by the platform admin. Never deleted, only turned off. */
export const subscriptionPlans = pgTable("subscription_plans", {
  id: id(),
  name: text().notNull(),
  monthlyPriceEtb: integer().notNull(),
  memberLimit: integer(), // null: no limit
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// A licensed group practice created by a professional. Clients book the organization; it assigns its members.
// Statuses reuse the professional ones: DRAFT -> PENDING_REVIEW -> APPROVED / NEEDS_INFO / REJECTED; SUSPENDED.
export const organizations = pgTable(
  "organizations",
  {
    id: id(),
    slug: text().notNull().unique(),
    name: text().notNull(),
    description: text(),
    languages: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    phone: text(),
    email: text(),
    // The professional who created it. One organization per owner.
    ownerProfessionalId: uuid()
      .notNull()
      .unique()
      .references(() => professionals.id, { onDelete: "restrict" }),
    status: professionalStatusEnum().notNull().default("DRAFT"),
    rejectionReason: text(), // also the admin's question when status is NEEDS_INFO, and the suspension reason
    submittedAt: ts(),
    approvedAt: ts(),
    isLive: boolean().notNull().default(false),
    // Where payouts go. The account number is stored encrypted; only the masked form is ever shown.
    payoutMethod: payoutMethodEnum(),
    payoutAccountName: text(),
    payoutAccountNumberMasked: text(),
    payoutAccountNumberEncrypted: text(),
    payoutBankName: text(),
    payoutBankCode: text(), // Chapa's bank id, for automatic transfers
    payoutAccountChangedAt: ts(),
    // Subscription: the plan the admin picked, an optional price for this organization only, the end of
    // the last paid month, and when it was paused for not paying (null: not paused).
    planId: uuid().references(() => subscriptionPlans.id, { onDelete: "set null" }),
    customMonthlyPriceEtb: integer(),
    paidUntil: ts(),
    pausedAt: ts(),
    liveAt: ts(), // when it last went live
    // Stage O6: clients rate the organization (approved reviews only), like professionals' rating
    ratingAvg: doublePrecision().notNull().default(0),
    ratingCount: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.status)],
);

/**
 * One month of an organization's subscription. The first invoice is created when a plan is set and its
 * month starts when it is paid; later ones are created a week before the paid month ends.
 */
export const subscriptionInvoices = pgTable(
  "subscription_invoices",
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    planName: text().notNull(),
    amountEtb: integer().notNull(),
    status: invoiceStatusEnum().notNull().default("OPEN"),
    isFirst: boolean().notNull().default(false),
    periodStart: ts(), // first invoice: set when paid
    periodEnd: ts(),
    dueAt: ts().notNull(),
    paidAt: ts(),
    paidVia: text(), // CHECKOUT | ADMIN | FREE
    note: text(), // admin: bank transfer reference, or why it was waived
    actorUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    remindersSent: integer().notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // One invoice per paid month: the renewal sweep cannot create the same month twice
  (t) => [uniqueIndex().on(t.organizationId, t.periodStart), index().on(t.status, t.dueAt)],
);

/**
 * When each member works for the organization (Addis local time), set by the owner or a manager. Separate from
 * the member's own working hours; their bookings of any kind still block these times.
 */
export const organizationShifts = pgTable(
  "organization_shifts",
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    weekday: integer().notNull(), // 0 = Sunday
    startTime: text().notNull(), // "09:00"
    endTime: text().notNull(),
  },
  (t) => [index().on(t.organizationId), index().on(t.professionalId)],
);

/** Days the whole organization is closed (holidays). */
export const organizationClosures = pgTable(
  "organization_closures",
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    startDate: date({ mode: "string" }).notNull(),
    endDate: date({ mode: "string" }).notNull(),
    reason: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.organizationId)],
);

/** The organization's prices. Online sessions only, in ETB. */
export const organizationFees = pgTable(
  "organization_fees",
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    sessionType: sessionTypeEnum().notNull(),
    durationMinutes: integer().notNull(),
    priceEtb: integer().notNull(),
  },
  (t) => [uniqueIndex().on(t.organizationId, t.sessionType, t.durationMinutes)],
);

/** Checkout payments for invoices. Kept apart from client payments (payment_transactions). */
export const subscriptionPayments = pgTable(
  "subscription_payments",
  {
    id: id(),
    invoiceId: uuid()
      .notNull()
      .references(() => subscriptionInvoices.id, { onDelete: "cascade" }),
    reference: text().notNull().unique(),
    amount: integer().notNull(),
    currency: currencyEnum().notNull().default("ETB"),
    status: paymentStatusEnum().notNull().default("PENDING"),
    providerCode: providerCodeEnum().notNull(),
    providerRef: text(),
    methodCode: text(),
    checkoutUrl: text(),
    failureReason: text(),
    verifiedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.invoiceId), index().on(t.status, t.createdAt)],
);

/** Owner and managers of an organization. */
export const organizationStaff = pgTable(
  "organization_staff",
  {
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: orgStaffRoleEnum().notNull(),
    name: text(), // managers' display name; owners use their professional name
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.userId] }), index().on(t.userId)],
);

/** Email invitations for managers. The link holds a token; only its hash is stored. */
export const organizationManagerInvites = pgTable(
  "organization_manager_invites",
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text().notNull(),
    name: text().notNull(),
    tokenHash: text().notNull().unique(),
    invitedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    expiresAt: ts().notNull(),
    acceptedAt: ts(),
    revokedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.organizationId)],
);

/** Professionals who work for an organization. Nobody is listed without accepting. One row per pair, reused on re-invite. */
export const organizationMembers = pgTable(
  "organization_members",
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    status: orgMemberStatusEnum().notNull().default("INVITED"),
    invitedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    invitedAt: ts().notNull().defaultNow(),
    respondedAt: ts(), // accepted or declined
    endedAt: ts(), // left or removed
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.organizationId, t.professionalId), index().on(t.professionalId)],
);

/** Every review decision on an organization, newest first in the admin console. */
export const organizationVerificationRecords = pgTable(
  "organization_verification_records",
  {
    id: id(),
    organizationId: uuid()
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    actorUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    decision: verificationDecisionEnum().notNull(),
    reason: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.organizationId)],
);

// ======================= SPONSORED (Phase 3) — declared early, bookings reference it =======================
export const sponsors = pgTable("sponsors", {
  id: id(),
  userId: uuid()
    .unique()
    .references(() => users.id, { onDelete: "set null" }),
  name: text().notNull(),
  kind: sponsorKindEnum().notNull(),
  contactEmail: text().notNull(),
  balanceEtb: integer().notNull().default(0),
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const sponsorPrograms = pgTable("sponsor_programs", {
  id: id(),
  sponsorId: uuid()
    .notNull()
    .references(() => sponsors.id, { onDelete: "cascade" }),
  name: text().notNull(),
  description: text(),
  eligibility: text(),
  maxSessionsPerClient: integer().notNull().default(4),
  subsidyPercent: integer().notNull().default(100), // 100 = free
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const sponsorProgramProfessionals = pgTable(
  "sponsor_program_professionals",
  {
    programId: uuid()
      .notNull()
      .references(() => sponsorPrograms.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.programId, t.professionalId] })],
);

export const sponsorshipApplications = pgTable(
  "sponsorship_applications",
  {
    id: id(),
    programId: uuid()
      .notNull()
      .references(() => sponsorPrograms.id, { onDelete: "cascade" }),
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    reason: text().notNull(),
    status: applicationStatusEnum().notNull().default("PENDING"),
    sessionsUsed: integer().notNull().default(0),
    decidedBy: uuid(),
    decidedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.programId, t.clientId)],
);

/** Every change to a sponsor balance: top-ups, reservations for bookings and releases. */
export const sponsorLedger = pgTable(
  "sponsor_ledger",
  {
    id: id(),
    sponsorId: uuid()
      .notNull()
      .references(() => sponsors.id, { onDelete: "cascade" }),
    amountEtb: integer().notNull(), // + top-up or release, - reservation
    kind: text().notNull(), // TOP_UP | RESERVE | RELEASE | ADJUST
    bookingId: uuid(),
    note: text(),
    createdBy: uuid(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.sponsorId, t.createdAt)],
);

export const discountCodes = pgTable("discount_codes", {
  id: id(),
  code: text().notNull().unique(),
  percentOff: integer(),
  amountOffEtb: integer(),
  maxUses: integer(),
  usedCount: integer().notNull().default(0),
  expiresAt: ts(),
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
});

// ======================= BOOKINGS (FR-13) =======================
export const bookings = pgTable(
  "bookings",
  {
    id: id(),
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id),
    familyMemberId: uuid().references(() => familyMembers.id, { onDelete: "set null" }),
    kind: bookingKindEnum().notNull().default("STANDARD"),
    sessionType: sessionTypeEnum().notNull(),
    durationMinutes: integer().notNull(),
    startsAt: ts().notNull(),
    endsAt: ts().notNull(),
    status: bookingStatusEnum().notNull().default("HELD"),
    price: integer().notNull(),
    currency: currencyEnum().notNull().default("ETB"),
    commissionPercent: doublePrecision().notNull().default(15),
    holdExpiresAt: ts(),
    acceptDeadline: ts(),
    confirmedAt: ts(),
    completedAt: ts(),
    cancelledAt: ts(),
    cancelledBy: roleEnum(),
    cancelReason: text(),
    shareRealName: boolean().notNull().default(false),
    clientNote: text(),
    clientTimezone: text().notNull().default("Africa/Addis_Ababa"),
    rescheduleCount: integer().notNull().default(0),
    followUpOfId: uuid(),
    clientPackageId: uuid().references(() => clientPackages.id),
    facilityId: uuid().references(() => partnerFacilities.id),
    sponsorshipId: uuid().references(() => sponsorshipApplications.id),
    discountCodeId: uuid().references(() => discountCodes.id),
    // Prompt 20: what the sponsor covers and what a discount code took off (ETB or the booking currency).
    // Full fee = price (paid by the client) + sponsorAmount + discountAmount. Earnings use the full fee.
    sponsorAmount: integer().notNull().default(0),
    discountAmount: integer().notNull().default(0),
    // A package session: its part of the package price, paid in advance (price stays 0 for the client).
    packageValue: integer().notNull().default(0),
    // The split of the full fee, fixed when the booking is made: HealConnect's commission and what the
    // professional (or organization) is credited when the session is given.
    commissionAmount: integer().notNull().default(0),
    payeeAmount: integer().notNull().default(0),
    createdByAgentId: uuid(),
    // Stage O5: booked with an organization. professionalId is the member held for (or confirmed to) the time.
    organizationId: uuid().references(() => organizations.id),
    assignmentStatus: orgAssignmentEnum(),
    assignDeadline: ts(),
    assignedBy: uuid(), // the owner or manager who confirmed or moved it; null when automatic
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.clientId, t.startsAt),
    index().on(t.professionalId, t.startsAt),
    index().on(t.status, t.holdExpiresAt),
    index().on(t.organizationId, t.startsAt),
    index().on(t.assignmentStatus, t.assignDeadline),
  ],
);

/**
 * A claimed (held or booked) time range. A row exists only while the booking is active.
 * A Postgres EXCLUDE constraint (migration 0001) makes overlapping rows for one professional impossible:
 * the database-level guard against double booking (Prompt 7).
 */
export const timeSlots = pgTable(
  "time_slots",
  {
    id: id(),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    startsAt: ts().notNull(),
    endsAt: ts().notNull(),
    bookingId: uuid()
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: "cascade" }),
  },
  (t) => [uniqueIndex().on(t.professionalId, t.startsAt)],
);

// ======================= SESSIONS (FR-14, FR-20) =======================
export const sessions = pgTable("sessions", {
  id: id(),
  bookingId: uuid()
    .notNull()
    .unique()
    .references(() => bookings.id, { onDelete: "cascade" }),
  roomName: text().notNull().unique(),
  status: sessionStatusEnum().notNull().default("SCHEDULED"),
  clientJoinedAt: ts(),
  professionalJoinedAt: ts(),
  startedAt: ts(),
  endedAt: ts(),
  recordingConsentClient: boolean().notNull().default(false),
  recordingConsentProfessional: boolean().notNull().default(false),
  createdAt: createdAt(),
});

export const sessionMessages = pgTable(
  "session_messages",
  {
    id: id(),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    senderUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    kind: messageKindEnum().notNull().default("TEXT"),
    bodyEncrypted: text(), // encrypted at rest
    voiceKey: text(), // storage key of encrypted voice note
    voiceSeconds: integer(),
    readAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.sessionId, t.createdAt)],
);

export const sessionNotes = pgTable(
  "session_notes",
  {
    id: id(),
    sessionId: uuid()
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    bodyEncrypted: text().notNull(), // encrypted; only the author can read
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.sessionId)],
);

export const prescriptions = pgTable("prescriptions", {
  id: id(),
  sessionId: uuid()
    .notNull()
    .references(() => sessions.id),
  professionalId: uuid()
    .notNull()
    .references(() => professionals.id),
  clientId: uuid()
    .notNull()
    .references(() => clients.id, { onDelete: "cascade" }),
  itemsEncrypted: text().notNull(), // encrypted JSON list of medicines
  notesEncrypted: text(),
  status: prescriptionStatusEnum().notNull().default("ISSUED"),
  verificationCode: text().notNull().unique(),
  pdfKey: text(),
  licenseNumber: text().notNull(),
  issuedAt: createdAt(),
  cancelledAt: ts(),
  cancelReason: text(),
});

// ======================= DOCUMENTS (FR-19) =======================
export const documents = pgTable(
  "documents",
  {
    id: id(),
    ownerClientId: uuid().references(() => clients.id, { onDelete: "cascade" }),
    ownerProfessionalId: uuid().references(() => professionals.id, { onDelete: "cascade" }),
    ownerOrganizationId: uuid().references(() => organizations.id, { onDelete: "cascade" }),
    kind: documentKindEnum().notNull(),
    fileName: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull(),
    storageKey: text().notNull().unique(), // file content is encrypted before storage
    scanStatus: scanStatusEnum().notNull().default("PENDING"),
    createdAt: createdAt(),
    deletedAt: ts(),
  },
  (t) => [index().on(t.ownerClientId), index().on(t.ownerProfessionalId), index().on(t.ownerOrganizationId)],
);

export const documentPermissions = pgTable(
  "document_permissions",
  {
    id: id(),
    documentId: uuid()
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    grantedAt: createdAt(),
    revokedAt: ts(),
    // The client asked this professional for their opinion on the document (second opinion, FR-19)
    opinionRequested: boolean().notNull().default(false),
  },
  (t) => [uniqueIndex().on(t.documentId, t.professionalId)],
);

// ======================= MATCHING (FR-15) =======================
export const matchingAnswers = pgTable(
  "matching_answers",
  {
    id: id(),
    clientId: uuid().references(() => clients.id, { onDelete: "cascade" }),
    answers: jsonb().notNull(),
    resultIds: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    riskFlag: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.clientId, t.createdAt)],
);

// ======================= REVIEWS (FR-24) =======================
export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    sessionId: uuid()
      .notNull()
      .unique() // once per session
      .references(() => sessions.id, { onDelete: "cascade" }),
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    // For an organization session: the member who gave it, kept for moderation only and never shown
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    // Stage O6: set for organization sessions; the rating then counts for the organization, not the member
    organizationId: uuid().references(() => organizations.id, { onDelete: "cascade" }),
    rating: integer().notNull(),
    text: text(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    isAnonymous: boolean().notNull().default(true),
    status: reviewStatusEnum().notNull().default("PENDING"),
    reply: text(),
    repliedAt: ts(),
    moderatedById: uuid(),
    moderatedAt: ts(),
    rejectReason: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.professionalId, t.status)],
);

export const reviewReports = pgTable(
  "review_reports",
  {
    id: id(),
    reviewId: uuid()
      .notNull()
      .references(() => reviews.id, { onDelete: "cascade" }),
    reporterUserId: uuid().notNull(),
    reason: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.reviewId, t.reporterUserId)],
);

// ======================= NOTIFICATIONS (FR-22) =======================
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    event: text().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    link: text(),
    readAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.createdAt)],
);

/** Log of messages sent. SMS content is never stored. */
export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: id(),
    userId: uuid().references(() => users.id, { onDelete: "set null" }),
    channel: notificationChannelEnum().notNull(),
    event: text().notNull(),
    status: deliveryStatusEnum().notNull().default("QUEUED"),
    provider: text(),
    error: text(),
    attempts: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.createdAt)],
);

export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  sms: boolean().notNull().default(true),
  email: boolean().notNull().default(true),
  push: boolean().notNull().default(true),
  quietStart: text(), // "22:00" local time
  quietEnd: text(), // "07:00"
});

export const pushTokens = pgTable("push_tokens", {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text().notNull().unique(),
  platform: text().notNull(), // "expo" | "web"
  createdAt: createdAt(),
});

// ======================= PAYMENTS (FR-05, FR-06, SRS 12) =======================
export const paymentProviders = pgTable("payment_providers", {
  code: providerCodeEnum().primaryKey(),
  name: text().notNull(),
  isActive: boolean().notNull().default(true),
  supportsUsd: boolean().notNull().default(false),
});

export const paymentMethods = pgTable("payment_methods", {
  code: text().primaryKey(), // TELEBIRR, CBE_BIRR, CARD, BANK_TRANSFER, PAYPAL
  name: text().notNull(),
  providerCode: providerCodeEnum()
    .notNull()
    .references(() => paymentProviders.code),
  isActive: boolean().notNull().default(true),
  currencies: currencyEnum()
    .array()
    .notNull()
    .default(sql`'{ETB}'`),
});

export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: id(),
    reference: text().notNull().unique(), // our tx_ref sent to the provider
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    bookingId: uuid().references(() => bookings.id),
    clientPackageId: uuid().references(() => clientPackages.id),
    amount: integer().notNull(),
    currency: currencyEnum().notNull(),
    status: paymentStatusEnum().notNull().default("PENDING"),
    providerCode: providerCodeEnum().notNull(),
    providerRef: text(),
    methodCode: text(), // reported by provider, e.g. telebirr
    description: text().notNull().default("HealConnect appointment"),
    checkoutUrl: text(),
    refundedAmount: integer().notNull().default(0),
    failureReason: text(),
    verifiedAt: ts(),
    expiresAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.status, t.createdAt), index().on(t.bookingId)],
);

export const transactionLogs = pgTable(
  "transaction_logs",
  {
    id: id(),
    paymentId: uuid()
      .notNull()
      .references(() => paymentTransactions.id, { onDelete: "cascade" }),
    event: text().notNull(),
    fromStatus: paymentStatusEnum(),
    toStatus: paymentStatusEnum(),
    source: text().notNull(), // WEBHOOK | VERIFY | ADMIN | SYSTEM | CLIENT
    idempotencyKey: text().unique(), // provider event id: never process twice
    payload: jsonb(), // sanitized: no card data
    createdAt: createdAt(),
  },
  (t) => [index().on(t.paymentId)],
);

export const refundRequests = pgTable(
  "refund_requests",
  {
    id: id(),
    paymentId: uuid()
      .notNull()
      .references(() => paymentTransactions.id),
    bookingId: uuid().references(() => bookings.id),
    amount: integer().notNull(),
    reason: text().notNull(),
    status: refundStatusEnum().notNull().default("REQUESTED"),
    failureReason: text(), // provider error when status is FAILED
    isAutomatic: boolean().notNull().default(false),
    requestedBy: uuid(),
    decidedBy: uuid(),
    decidedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.status)],
);

export const payouts = pgTable(
  "payouts",
  {
    id: id(),
    // Paid to a professional or (stage O6) to an organization: exactly one of the two
    professionalId: uuid().references(() => professionals.id, { onDelete: "cascade" }),
    organizationId: uuid().references(() => organizations.id, { onDelete: "cascade" }),
    amount: integer().notNull(),
    currency: currencyEnum().notNull().default("ETB"),
    method: payoutMethodEnum().notNull(),
    accountName: text().notNull(),
    accountNumberMasked: text().notNull(),
    accountNumberEncrypted: text().notNull(), // encrypted
    bankName: text(),
    bankCode: text(), // Chapa's bank id; without it the payout can only be sent by hand
    // The transfer fee comes out of the amount: the payee receives amount - feeAmount
    feePercent: doublePrecision().notNull().default(0),
    feeAmount: integer().notNull().default(0),
    automatic: boolean().notNull().default(false), // sent without an admin (under the daily limit)
    providerReference: text(), // our reference at Chapa, for verifying the transfer
    failureReason: text(),
    sentAt: ts(),
    status: payoutStatusEnum().notNull().default("REQUESTED"),
    decidedBy: uuid(),
    decidedAt: ts(),
    paidAt: ts(),
    rejectReason: text(),
    createdAt: createdAt(),
  },
  (t) => [
    check("payouts_one_payee", sql`num_nonnulls(${t.professionalId}, ${t.organizationId}) = 1`),
    index().on(t.organizationId),
  ],
);

/** Earnings ledger: balance = sum(amount) per professional (or organization) and currency. */
export const earningEntries = pgTable(
  "earning_entries",
  {
    id: id(),
    // A professional's or (stage O6) an organization's ledger: exactly one of the two
    professionalId: uuid().references(() => professionals.id, { onDelete: "cascade" }),
    organizationId: uuid().references(() => organizations.id, { onDelete: "cascade" }),
    bookingId: uuid().references(() => bookings.id),
    payoutId: uuid().references(() => payouts.id),
    invoiceId: uuid().references(() => subscriptionInvoices.id), // SUBSCRIPTION lines
    type: ledgerTypeEnum().notNull(),
    amount: integer().notNull(), // signed
    currency: currencyEnum().notNull(),
    // Session lines (and their refund reversals): the session fee and HealConnect's commission on it.
    // amount = grossAmount - commissionAmount.
    grossAmount: integer(),
    commissionAmount: integer(),
    description: text(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex().on(t.bookingId, t.type),
    index().on(t.professionalId, t.createdAt),
    index().on(t.organizationId, t.createdAt),
    uniqueIndex().on(t.invoiceId),
    check("earning_entries_one_owner", sql`num_nonnulls(${t.professionalId}, ${t.organizationId}) = 1`),
  ],
);

/** Every contact unlock is recorded (section 5). */
export const contactAccessRecords = pgTable(
  "contact_access_records",
  {
    id: id(),
    bookingId: uuid()
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    paymentId: uuid()
      .notNull()
      .references(() => paymentTransactions.id),
    kind: contactAccessKindEnum().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex().on(t.bookingId, t.kind)],
);

// ======================= ADMIN, VERIFICATION, AUDIT (FR-09, FR-10) =======================
export const verificationRecords = pgTable(
  "verification_records",
  {
    id: id(),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    actorUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    decision: verificationDecisionEnum().notNull(),
    reason: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.professionalId)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    actorUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    action: text().notNull(), // e.g. "professional.approve", "client_file.view"
    entityType: text().notNull(),
    entityId: text(),
    ip: text(),
    metadata: jsonb(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.entityType, t.entityId),
    index().on(t.actorUserId, t.createdAt),
    index().on(t.createdAt),
  ],
);

export const appSettings = pgTable("app_settings", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedAt: updatedAt(),
});

export const crisisLines = pgTable("crisis_lines", {
  id: id(),
  name: text().notNull(),
  phone: text().notNull(),
  description: text(),
  available: text(), // "24/7"
  sortOrder: integer().notNull().default(0),
  isActive: boolean().notNull().default(true),
});

// ======================= SUPPORT AND CALL CENTER (FR-18, FR-25) =======================
export const supportAgents = pgTable("support_agents", {
  id: id(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text().notNull(),
  languages: text()
    .array()
    .notNull()
    .default(sql`'{}'`),
  isOnline: boolean().notNull().default(false),
  createdAt: createdAt(),
});

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: id(),
    number: serial().unique(),
    clientId: uuid().references(() => clients.id, { onDelete: "set null" }),
    callerPhone: text(),
    subject: text().notNull(),
    status: ticketStatusEnum().notNull().default("OPEN"),
    priority: ticketPriorityEnum().notNull().default("NORMAL"),
    isCrisis: boolean().notNull().default(false),
    channel: text().notNull().default("CHAT"), // CHAT | PHONE | EMAIL
    assignedAgentId: uuid().references(() => supportAgents.id, { onDelete: "set null" }),
    createdByUserId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.status, t.isCrisis)],
);

export const supportMessages = pgTable("support_messages", {
  id: id(),
  ticketId: uuid()
    .notNull()
    .references(() => supportTickets.id, { onDelete: "cascade" }),
  authorUserId: uuid().references(() => users.id, { onDelete: "set null" }),
  body: text().notNull(),
  isInternal: boolean().notNull().default(false), // agent notes
  createdAt: createdAt(),
});

/** Call logs never store call content. */
export const callLogs = pgTable("call_logs", {
  id: id(),
  sessionId: uuid().references(() => sessions.id, { onDelete: "set null" }),
  agentId: uuid().references(() => supportAgents.id, { onDelete: "set null" }),
  direction: callDirectionEnum().notNull(),
  proxyNumber: text(),
  providerRef: text(),
  status: text().notNull(),
  durationSec: integer().notNull().default(0),
  createdAt: createdAt(),
});

// ======================= PARTNER LINKS (FR-23) =======================
export const facilityProfessionals = pgTable(
  "facility_professionals",
  {
    facilityId: uuid()
      .notNull()
      .references(() => partnerFacilities.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.facilityId, t.professionalId] })],
);

export const facilityAdmins = pgTable("facility_admins", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  facilityId: uuid()
    .notNull()
    .references(() => partnerFacilities.id, { onDelete: "cascade" }),
});

export const opdSchedules = pgTable("opd_schedules", {
  id: id(),
  facilityId: uuid()
    .notNull()
    .references(() => partnerFacilities.id, { onDelete: "cascade" }),
  professionalId: uuid()
    .notNull()
    .references(() => professionals.id, { onDelete: "cascade" }),
  weekday: integer().notNull(),
  startTime: text().notNull(),
  endTime: text().notNull(),
});

// ======================= SELF-HELP (FR-27) =======================
export const contentArticles = pgTable(
  "content_articles",
  {
    id: id(),
    translationGroup: uuid().notNull(), // same article in en/am/om shares this
    locale: text().notNull(),
    slug: text().notNull(),
    kind: contentKindEnum().notNull().default("ARTICLE"),
    title: text().notNull(),
    summary: text(),
    coverUrl: text(),
    body: text().notNull(), // markdown
    videoUrl: text(),
    category: text().notNull(), // anxiety, depression, stress, sleep, relationships, grief
    readingMinutes: integer().notNull().default(3),
    reviewedByProfessionalId: uuid().references(() => professionals.id, { onDelete: "set null" }),
    status: contentStatusEnum().notNull().default("DRAFT"),
    publishedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex().on(t.locale, t.slug), index().on(t.category, t.status)],
);

// ======================= CARE PLANS (follow-up after a session) =======================
// After a completed session the professional either proposes a care plan or records "no follow-up needed"
// (a plan row with no items). The client accepts, asks for changes or declines. Items are follow-up steps
// with a due date. Message, goals, client comment and task text are health details: encrypted at rest.
export const carePlanStatusEnum = pgEnum("care_plan_status", [
  "NO_FOLLOW_UP",
  "PROPOSED",
  "CHANGES_REQUESTED",
  "ACTIVE",
  "DECLINED",
  "EXPIRED",
  "COMPLETED",
  "ENDED",
]);
export const carePlanItemTypeEnum = pgEnum("care_plan_item_type", ["SESSION", "ASSESSMENT", "ASSIGNMENT"]);
export const carePlanItemStatusEnum = pgEnum("care_plan_item_status", [
  "PENDING",
  "DONE",
  "MISSED",
  "CANCELLED",
]);

export const carePlans = pgTable(
  "care_plans",
  {
    id: id(),
    clientId: uuid()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    professionalId: uuid()
      .notNull()
      .references(() => professionals.id, { onDelete: "cascade" }),
    familyMemberId: uuid().references(() => familyMembers.id, { onDelete: "set null" }),
    sourceBookingId: uuid()
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: "cascade" }),
    status: carePlanStatusEnum().notNull(),
    messageEncrypted: text(),
    goalsEncrypted: text(), // JSON array of strings, encrypted
    clientCommentEncrypted: text(), // change request or decline reason
    proposedAt: ts(),
    expiresAt: ts(), // no answer by then: EXPIRED
    remindersSent: integer().notNull().default(0),
    respondedAt: ts(),
    consentAt: ts(), // client agreed to share assessment results with this professional
    endedAt: ts(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index().on(t.professionalId, t.status),
    index().on(t.clientId, t.status),
    index().on(t.status, t.expiresAt),
  ],
);

export const carePlanItems = pgTable(
  "care_plan_items",
  {
    id: id(),
    planId: uuid()
      .notNull()
      .references(() => carePlans.id, { onDelete: "cascade" }),
    type: carePlanItemTypeEnum().notNull(),
    sortOrder: integer().notNull().default(0),
    dueAt: ts().notNull(),
    sessionType: sessionTypeEnum(), // SESSION
    tool: text(), // ASSESSMENT: PHQ9 | GAD7
    articleId: uuid().references(() => contentArticles.id, { onDelete: "set null" }), // ASSIGNMENT
    taskEncrypted: text(), // ASSIGNMENT: free-text task
    status: carePlanItemStatusEnum().notNull().default("PENDING"),
    bookingId: uuid().references(() => bookings.id, { onDelete: "set null" }), // SESSION: the session that did it
    score: integer(), // ASSESSMENT: score and band only, never the answers
    band: text(),
    flagged: boolean().notNull().default(false), // self-harm item answered above 0
    remindedAt: ts(),
    nudgedAt: ts(),
    completedAt: ts(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.planId), index().on(t.status, t.dueAt)],
);

export const selfCheckResults = pgTable("self_check_results", {
  id: id(),
  clientId: uuid().references(() => clients.id, { onDelete: "cascade" }),
  tool: text().notNull(), // PHQ9 | GAD7
  score: integer().notNull(),
  band: text().notNull(),
  createdAt: createdAt(),
});

// ======================= RELATIONS (for db.query.* with "with") =======================
export const usersRelations = relations(users, ({ one, many }) => ({
  client: one(clients, { fields: [users.id], references: [clients.userId] }),
  professional: one(professionals, { fields: [users.id], references: [professionals.userId] }),
  supportAgent: one(supportAgents, { fields: [users.id], references: [supportAgents.userId] }),
  notifications: many(notifications),
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
  user: one(users, { fields: [clients.userId], references: [users.id] }),
  familyMembers: many(familyMembers),
  bookings: many(bookings),
}));

export const familyMembersRelations = relations(familyMembers, ({ one }) => ({
  client: one(clients, { fields: [familyMembers.clientId], references: [clients.id] }),
}));

export const professionalsRelations = relations(professionals, ({ one, many }) => ({
  user: one(users, { fields: [professionals.userId], references: [users.id] }),
  specializations: many(professionalSpecializations),
  languages: many(professionalLanguages),
  fees: many(consultationFees),
  packages: many(consultationPackages),
  availability: many(availability),
  timeOff: many(timeOff),
  qualifications: many(qualifications),
  licenses: many(licenses),
  bookings: many(bookings),
  reviews: many(reviews),
  facilities: many(facilityProfessionals),
}));

export const professionalSpecializationsRelations = relations(professionalSpecializations, ({ one }) => ({
  professional: one(professionals, {
    fields: [professionalSpecializations.professionalId],
    references: [professionals.id],
  }),
  specialization: one(specializations, {
    fields: [professionalSpecializations.specializationId],
    references: [specializations.id],
  }),
}));

export const professionalLanguagesRelations = relations(professionalLanguages, ({ one }) => ({
  professional: one(professionals, {
    fields: [professionalLanguages.professionalId],
    references: [professionals.id],
  }),
  language: one(languages, { fields: [professionalLanguages.languageCode], references: [languages.code] }),
}));

export const consultationFeesRelations = relations(consultationFees, ({ one }) => ({
  professional: one(professionals, {
    fields: [consultationFees.professionalId],
    references: [professionals.id],
  }),
}));
export const consultationPackagesRelations = relations(consultationPackages, ({ one }) => ({
  professional: one(professionals, {
    fields: [consultationPackages.professionalId],
    references: [professionals.id],
  }),
}));
export const availabilityRelations = relations(availability, ({ one }) => ({
  professional: one(professionals, { fields: [availability.professionalId], references: [professionals.id] }),
}));
export const timeOffRelations = relations(timeOff, ({ one }) => ({
  professional: one(professionals, { fields: [timeOff.professionalId], references: [professionals.id] }),
}));
export const qualificationsRelations = relations(qualifications, ({ one }) => ({
  professional: one(professionals, {
    fields: [qualifications.professionalId],
    references: [professionals.id],
  }),
}));
export const licensesRelations = relations(licenses, ({ one }) => ({
  professional: one(professionals, { fields: [licenses.professionalId], references: [professionals.id] }),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  client: one(clients, { fields: [bookings.clientId], references: [clients.id] }),
  professional: one(professionals, { fields: [bookings.professionalId], references: [professionals.id] }),
  familyMember: one(familyMembers, { fields: [bookings.familyMemberId], references: [familyMembers.id] }),
  session: one(sessions, { fields: [bookings.id], references: [sessions.bookingId] }),
  timeSlot: one(timeSlots, { fields: [bookings.id], references: [timeSlots.bookingId] }),
  payments: many(paymentTransactions),
}));

export const sessionsRelations = relations(sessions, ({ one, many }) => ({
  booking: one(bookings, { fields: [sessions.bookingId], references: [bookings.id] }),
  messages: many(sessionMessages),
  notes: many(sessionNotes),
}));

export const sessionMessagesRelations = relations(sessionMessages, ({ one }) => ({
  session: one(sessions, { fields: [sessionMessages.sessionId], references: [sessions.id] }),
}));
export const sessionNotesRelations = relations(sessionNotes, ({ one }) => ({
  session: one(sessions, { fields: [sessionNotes.sessionId], references: [sessions.id] }),
}));

export const paymentTransactionsRelations = relations(paymentTransactions, ({ one, many }) => ({
  booking: one(bookings, { fields: [paymentTransactions.bookingId], references: [bookings.id] }),
  client: one(clients, { fields: [paymentTransactions.clientId], references: [clients.id] }),
  logs: many(transactionLogs),
}));
export const transactionLogsRelations = relations(transactionLogs, ({ one }) => ({
  payment: one(paymentTransactions, {
    fields: [transactionLogs.paymentId],
    references: [paymentTransactions.id],
  }),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  professional: one(professionals, { fields: [reviews.professionalId], references: [professionals.id] }),
  client: one(clients, { fields: [reviews.clientId], references: [clients.id] }),
}));

export const facilityProfessionalsRelations = relations(facilityProfessionals, ({ one }) => ({
  facility: one(partnerFacilities, {
    fields: [facilityProfessionals.facilityId],
    references: [partnerFacilities.id],
  }),
  professional: one(professionals, {
    fields: [facilityProfessionals.professionalId],
    references: [professionals.id],
  }),
}));
export const partnerFacilitiesRelations = relations(partnerFacilities, ({ many }) => ({
  professionals: many(facilityProfessionals),
}));
