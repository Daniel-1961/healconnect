// Response types (DTOs) returned by the API. Shared by web, admin and mobile.
import type {
  BookingStatus,
  Currency,
  Gender,
  OrgDocumentKind,
  PaymentStatus,
  ProfessionalStatus,
  ProfessionalType,
  Role,
  SessionType,
  UiLocale,
} from "./constants";

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface MeDto {
  id: string;
  role: Role;
  email: string | null;
  phone: string | null;
  language: UiLocale;
  twoFactorEnabled: boolean;
  client?: {
    id: string;
    nickname: string;
    fullName: string | null;
    isAnonymous: boolean;
    city: string | null;
    timezone: string;
    shareRealNameByDefault: boolean;
  } | null;
  professional?: { id: string; status: ProfessionalStatus; fullName: string; slug: string } | null;
  /** The organization this user owns or manages, if any. */
  organization?: {
    id: string;
    name: string;
    status: ProfessionalStatus;
    role: OrgStaffRole;
  } | null;
}

export interface AuthResponse {
  accessToken: string;
  user: MeDto;
}

export interface FeeDto {
  id: string;
  sessionType: SessionType;
  durationMinutes: number;
  priceEtb: number;
  priceUsd: number;
}

export interface ProfessionalCardDto {
  id: string;
  slug: string;
  fullName: string;
  title: string | null;
  type: ProfessionalType;
  photoUrl: string | null;
  gender: Gender;
  city: string;
  verified: boolean;
  specializations: { slug: string; name: string }[];
  languages: string[];
  sessionTypes: SessionType[];
  yearsExperience: number;
  rating: number;
  reviewCount: number;
  fromPriceEtb: number | null;
  fromPriceUsd: number | null;
  nextAvailableAt: string | null;
  acceptsAbroad: boolean;
}

export interface ProfessionalProfileDto extends ProfessionalCardDto {
  bio: string | null;
  qualifications: { degree: string; institution: string; year: number }[];
  fees: FeeDto[];
  packages: {
    id: string;
    name: string;
    sessionCount: number;
    sessionType: SessionType;
    durationMinutes: number;
    priceEtb: number;
    priceUsd: number;
  }[];
  freeFollowUpDays: number;
  instantBooking: boolean;
  allowContactUnlock: boolean;
  facilities: {
    id: string;
    slug: string;
    name: string;
    city: string;
    isInternational: boolean;
    offersVideoFollowUp: boolean;
  }[];
  reviewSummary: { average: number; count: number; tags: Record<string, number> };
  latestReviews: ReviewDto[];
}

export interface ReviewDto {
  id: string;
  rating: number;
  text: string | null;
  tags: string[];
  authorName: string;
  createdAt: string;
  reply: string | null;
}

export interface SlotDto {
  startsAt: string;
  endsAt: string;
}

export interface SlotDayDto {
  date: string; // YYYY-MM-DD in Addis Ababa
  ethiopianDate: string;
  slots: SlotDto[];
}

export interface BookingDto {
  id: string;
  status: BookingStatus;
  sessionType: SessionType;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  holdExpiresAt: string | null;
  acceptDeadline: string | null;
  price: number;
  currency: Currency;
  isFollowUp: boolean;
  /** Client view: a free follow-up can be booked for this session until this time (WEB-05). */
  followUpUntil?: string | null;
  professional: {
    id: string;
    slug: string;
    fullName: string;
    title: string | null;
    type: ProfessionalType;
    photoUrl: string | null;
  };
  client: { id: string; displayName: string };
  payment: { id: string; status: PaymentStatus; reference: string } | null;
  sessionId: string | null;
  /** Note the client wrote when booking. Null for staff. */
  clientNote: string | null;
  /** The client already left a review for this session. */
  reviewed: boolean;
  canCancel: boolean;
  canReschedule: boolean;
  refundPercent: number;
  contact: ContactAccessDto | null;
  canUnlockContact: boolean;
  createdAt: string;
  /**
   * Stage O5: booked with an organization. While the assignment is PROVISIONAL the client sees the
   * organization in `professional` (name only) and no member is named.
   */
  organization?: { id: string; slug: string; name: string } | null;
  assignment?: OrgAssignment | null;
}

export interface ContactAccessDto {
  clinicAddress?: string | null;
  clinicPhone?: string | null;
  personalPhone?: string | null;
  personalEmail?: string | null;
}

export interface PaymentStartDto {
  paymentId: string;
  reference: string;
  checkoutUrl: string | null; // null when amount is 0 (free follow-up)
  status: PaymentStatus;
}

export interface SessionJoinDto {
  sessionId: string;
  type: SessionType;
  livekitUrl: string;
  token: string;
  roomName: string;
  startsAt: string;
  endsAt: string;
  role: "client" | "professional";
  otherName: string;
}

export interface NotificationDto {
  id: string;
  event: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
  link: string | null;
}

export interface CrisisLineDto {
  id: string;
  name: string;
  phone: string;
  description: string | null;
  available: string | null;
}

// ---------- Partner facilities (FR-23) ----------
export interface FacilityCardDto {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  city: string;
  services: string[];
  isInternational: boolean;
  offersVideoFollowUp: boolean;
  staffCount: number;
}

export interface OpdHoursDto {
  professionalId: string;
  weekday: number; // 0 = Sunday
  startTime: string;
  endTime: string;
}

export interface FacilityDto extends FacilityCardDto {
  address: string;
  phone: string;
  latitude: number | null;
  longitude: number | null;
  openingHours: Record<string, string> | null;
  staff: ProfessionalCardDto[];
  opd: OpdHoursDto[];
}

// ---------- Care plans (follow-up after a session) ----------
export const CARE_PLAN_STATUSES = [
  "NO_FOLLOW_UP",
  "PROPOSED",
  "CHANGES_REQUESTED",
  "ACTIVE",
  "DECLINED",
  "EXPIRED",
  "COMPLETED",
  "ENDED",
] as const;
export type CarePlanStatus = (typeof CARE_PLAN_STATUSES)[number];
export type CarePlanItemType = "SESSION" | "ASSESSMENT" | "ASSIGNMENT";
export type CarePlanItemStatus = "PENDING" | "DONE" | "MISSED" | "CANCELLED";
export type CarePlanTool = "PHQ9" | "GAD7";

export interface CarePlanItemDto {
  id: string;
  type: CarePlanItemType;
  status: CarePlanItemStatus;
  dueAt: string;
  sessionType: SessionType | null; // SESSION
  tool: CarePlanTool | null; // ASSESSMENT
  article: { id: string; slug: string; title: string } | null; // ASSIGNMENT from the self-help library
  task: string | null; // ASSIGNMENT written by the professional
  bookingId: string | null;
  completedAt: string | null;
  /** Professional only: assessment results. */
  score?: number | null;
  band?: string | null;
  flagged?: boolean;
}

export interface CarePlanDto {
  id: string;
  status: CarePlanStatus;
  sourceBookingId: string;
  message: string | null;
  goals: string[];
  clientComment: string | null;
  proposedAt: string | null;
  expiresAt: string | null;
  respondedAt: string | null;
  endedAt: string | null;
  createdAt: string;
  professional: { id: string; slug: string; fullName: string; title: string | null; photoUrl: string | null };
  client: { id: string; displayName: string };
  items: CarePlanItemDto[];
  progress: { done: number; total: number };
}

/** A completed session the professional has not decided next steps for yet. */
export interface CareDecisionDueDto {
  bookingId: string;
  clientDisplayName: string;
  endedAt: string;
}

// ---------- Organizations (docs/organizations-plan.md) ----------
/** What still has to be filled in before an organization can be sent for review. */
export type OrgMissing = "name" | "description" | "languages" | "phone" | "email" | "payout" | "documents";

export interface OrgDocumentDto {
  id: string;
  kind: OrgDocumentKind;
  fileName: string;
  createdAt: string;
}

/** The owner's view of their organization and its application. */
export interface OrganizationDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  languages: string[];
  phone: string | null;
  email: string | null;
  status: ProfessionalStatus;
  /** The admin's reason (rejected, suspended) or question (more information needed). */
  reviewNote: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  payout: {
    method: "BANK" | "TELEBIRR";
    accountName: string;
    accountNumberMasked: string;
    bankName: string | null;
  } | null;
  documents: OrgDocumentDto[];
  missing: OrgMissing[];
}

export interface AdminOrganizationRow {
  id: string;
  name: string;
  slug: string;
  status: ProfessionalStatus;
  ownerName: string;
  ownerEmail: string | null;
  submittedAt: string | null;
  documentCount: number;
}

export interface AdminOrganizationDetail extends Omit<OrganizationDto, "documents" | "missing"> {
  owner: {
    professionalId: string;
    fullName: string;
    slug: string;
    email: string | null;
    status: ProfessionalStatus;
  };
  documents: (OrgDocumentDto & { mimeType: string; url: string })[];
  /** Stage O7: paid sessions still to happen (the admin may cancel them when suspending) */
  upcomingSessions: number;
  history: {
    id: string;
    decision: string;
    reason: string | null;
    createdAt: string;
    actorEmail: string | null;
  }[];
}

export type OrgStaffRole = "OWNER" | "MANAGER";
export type OrgMemberStatus = "INVITED" | "ACTIVE" | "DECLINED" | "LEFT" | "REMOVED";

/** GET /org: the organization area for its owner and managers. */
export interface OrgAreaDto {
  organization: {
    id: string;
    slug: string;
    name: string;
    status: ProfessionalStatus;
    isLive: boolean;
    reviewNote: string | null;
  };
  role: OrgStaffRole;
  twoFactorEnabled: boolean;
  counts: { activeMembers: number; invitedMembers: number; managers: number; openManagerInvites: number };
  subscription: { state: OrgSubscriptionState; paidUntil: string | null };
}

// ---------- Organization subscriptions (stage O3) ----------

/**
 * NO_PLAN: the admin has not picked a plan yet. FIRST_PAYMENT_DUE: a plan is set, nothing paid yet.
 * ACTIVE: paid. DUE: the next month's invoice is waiting. OVERDUE: past its due date, within the grace period.
 * PAUSED: not paid after the grace period; hidden and no new bookings until paid.
 */
export type OrgSubscriptionState = "NO_PLAN" | "FIRST_PAYMENT_DUE" | "ACTIVE" | "DUE" | "OVERDUE" | "PAUSED";
export type InvoiceStatus = "OPEN" | "PAID" | "WAIVED";

export interface SubscriptionPlanDto {
  id: string;
  name: string;
  monthlyPriceEtb: number;
  memberLimit: number | null;
  isActive: boolean;
  organizationCount: number;
}

export interface SubscriptionInvoiceDto {
  id: string;
  planName: string;
  amountEtb: number;
  status: InvoiceStatus;
  isFirst: boolean;
  periodStart: string | null;
  periodEnd: string | null;
  dueAt: string;
  paidAt: string | null;
  paidVia: string | null;
  note: string | null;
  overdue: boolean;
}

export interface OrgSubscriptionDto {
  state: OrgSubscriptionState;
  plan: { id: string; name: string; memberLimit: number | null } | null;
  /** The monthly price this organization pays (its own price if the admin set one). */
  priceEtb: number | null;
  customMonthlyPriceEtb: number | null;
  paidUntil: string | null;
  pausedAt: string | null;
  /** When an overdue invoice pauses the organization. */
  graceEndsAt: string | null;
  invoices: SubscriptionInvoiceDto[];
  /** Stage O6: the organization's earnings available to pay an invoice, in birr */
  balanceEtb: number;
}

export interface AdminInvoiceRow extends SubscriptionInvoiceDto {
  organization: { id: string; name: string };
}

export interface OrgMemberDto {
  id: string;
  professionalId: string;
  fullName: string;
  title: string | null;
  slug: string;
  type: ProfessionalType;
  photoUrl: string | null;
  status: OrgMemberStatus;
  isOwner: boolean;
  invitedAt: string;
  respondedAt: string | null;
  endedAt: string | null;
}

export interface OrgStaffDto {
  userId: string;
  name: string;
  email: string | null;
  role: OrgStaffRole;
  twoFactorEnabled: boolean;
  since: string;
}
export interface OrgManagerInviteDto {
  id: string;
  name: string;
  email: string;
  expiresAt: string;
  expired: boolean;
  createdAt: string;
}
export interface OrgManagersDto {
  staff: OrgStaffDto[];
  invites: OrgManagerInviteDto[];
}

/** GET /org-invites/:token: what the invited manager sees before creating their account. */
export interface OrgInviteInfoDto {
  organizationName: string;
  name: string;
  email: string;
}

/** A professional's own memberships and invitations (GET /pro/organizations). */
export interface ProOrgMembershipDto {
  id: string;
  status: OrgMemberStatus;
  invitedAt: string;
  respondedAt: string | null;
  organization: { id: string; slug: string; name: string; description: string | null; languages: string[] };
  /** When the organization has this member on shift (Addis time). */
  shifts: OrgShiftDto[];
}

// ---------- Organization calendar, prices, public pages (stage O4) ----------

export interface OrgShiftDto {
  weekday: number;
  startTime: string;
  endTime: string;
}
export interface OrgCalendarDto {
  members: {
    professionalId: string;
    fullName: string;
    title: string | null;
    photoUrl: string | null;
    shifts: OrgShiftDto[];
  }[];
  closures: { id: string; startDate: string; endDate: string; reason: string | null }[];
}
export interface OrgFeeDto {
  sessionType: "VIDEO" | "VOICE" | "CHAT" | "PHONE";
  durationMinutes: number;
  priceEtb: number;
}
export type OrgLiveMissing =
  "approved" | "paused" | "subscription" | "members" | "shifts" | "fees" | "ownerTwoStep";
export interface OrgLiveDto {
  isLive: boolean;
  liveAt: string | null;
  missing: OrgLiveMissing[];
}
/** An organization in Find. */
export interface PublicOrgCardDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  languages: string[];
  sessionTypes: string[];
  fromPriceEtb: number | null;
  nextAvailable: string | null;
  /** Stage O6: clients' rating of the organization (approved reviews) */
  ratingAvg: number;
  ratingCount: number;
}
/** The organization's public page. */
export interface PublicOrgDto extends PublicOrgCardDto {
  fees: OrgFeeDto[];
  memberCount: number;
  approvedAt: string | null;
  reviewSummary: OrgReviewSummaryDto;
  latestReviews: OrgReviewDto[];
}

export interface CareAssessmentResultDto {
  score: number;
  band: string;
  crisis: boolean;
}

// ---------- Organization bookings (stage O5) ----------

export type OrgAssignment = "PROVISIONAL" | "CONFIRMED";
/** What the owner and managers see about a booking: no client name, note or health details. */
export interface OrgBookingDto {
  id: string;
  status: BookingStatus;
  sessionType: SessionType;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  /** The client's app language */
  language: string;
  assignment: OrgAssignment | null;
  assignDeadline: string | null;
  member: { professionalId: string; fullName: string; title: string | null; photoUrl: string | null };
  canChange: boolean;
  cancelledBy: string | null;
}
/** A member who could take a booking at its time. */
export interface OrgCandidateDto {
  professionalId: string;
  fullName: string;
  title: string | null;
  photoUrl: string | null;
  current: boolean;
  /** Organization sessions this member has that day */
  sessionsThatDay: number;
}

// ---------- Organization money and reviews (stage O6) ----------

/** A session line's split: the session fee, HealConnect's commission on it, and (the line's amount) the share. */
export interface LedgerSplitDto {
  fee: number;
  commission: number;
  commissionPercent: number;
  /** A session from a prepaid package: the fee is its part of the package price */
  packageSession: boolean;
}
export interface OrgLedgerLineDto {
  id: string;
  type: "SESSION_EARNING" | "PAYOUT" | "ADJUSTMENT" | "REFUND_REVERSAL" | "SUBSCRIPTION";
  amount: number;
  currency: string;
  description: string | null;
  createdAt: string;
  /** For session lines: which session (the member's name is shown to the owner) */
  session: { startsAt: string; sessionType: string; durationMinutes: number; memberName: string } | null;
  split: LedgerSplitDto | null;
}
// ---------- Payouts (professionals and organizations) ----------

export type PayoutStatus = "REQUESTED" | "APPROVED" | "PROCESSING" | "PAID" | "REJECTED" | "FAILED";
/** A bank or mobile wallet from Chapa's list (GET /payout-banks). */
export interface PayoutBankDto {
  code: string;
  name: string;
  isMobileMoney: boolean;
  accountLength: number | null;
}
export interface PayoutAccountDto {
  method: "BANK" | "TELEBIRR";
  accountName: string;
  accountNumberMasked: string;
  bankName: string | null;
  bankCode: string | null;
  /** False for an older account typed in by hand: payouts to it are sent by an admin */
  fromList: boolean;
}
/** The rules set by the admin, shown before a payout is asked for. */
export interface PayoutTermsDto {
  feePercent: number;
  holdHours: number;
  automatic: boolean;
  autoDailyLimitEtb: number;
  accountChangeWaitHours: number;
}
/** available: can be withdrawn now. waiting: earnings still in the waiting period, free at waitingUntil. */
export interface WithdrawDto {
  balance: number;
  available: number;
  waiting: number;
  waitingUntil: string | null;
}
export interface PayoutDto {
  id: string;
  amount: number;
  currency: string;
  method: string;
  bankName: string | null;
  accountNumberMasked: string;
  status: PayoutStatus;
  rejectReason: string | null;
  failureReason: string | null;
  /** The transfer fee, taken from the amount: the payee receives amount - feeAmount */
  feeAmount: number;
  feePercent: number;
  automatic: boolean;
  createdAt: string;
  paidAt: string | null;
}
/** @deprecated name kept for the organization pages */
export type OrgPayoutDto = PayoutDto;
export interface OrgEarningsDto {
  balanceEtb: number;
  minPayoutEtb: number;
  withdraw: WithdrawDto;
  terms: PayoutTermsDto;
  payoutAccount: PayoutAccountDto | null;
  ledger: OrgLedgerLineDto[];
  hasMore: boolean;
  payouts: PayoutDto[];
}
/** A member's organization sessions on their own earnings page: paid through the organization. */
export interface ProOrgSessionDto {
  id: string;
  startsAt: string;
  sessionType: string;
  durationMinutes: number;
  status: string;
  organization: string;
}
export interface OrgReviewDto {
  id: string;
  rating: number;
  text: string | null;
  tags: string[];
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
  /** Owner and managers only: approved reviews are public, pending ones wait for HealConnect */
  status?: string;
}
export interface OrgReviewSummaryDto {
  average: number;
  count: number;
  tags: Record<string, number>;
}
