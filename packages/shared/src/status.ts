// One table for every status shown on screen (CON-03, PRO-18, PRO-19, ADM-20): its colour here, its label in
// i18n under `statuses.<family>.<STATUS>`. Screens show a StatusBadge, never the raw value.
export type StatusTone = "neutral" | "teal" | "success" | "warning" | "danger";

export const STATUS_TONES = {
  booking: {
    HELD: "warning",
    PENDING_ACCEPT: "warning",
    CONFIRMED: "success",
    COMPLETED: "teal",
    CANCELLED: "neutral",
    NO_SHOW: "danger",
    REFUNDED: "neutral",
  },
  payment: {
    PENDING: "warning",
    SUCCESSFUL: "success",
    FAILED: "danger",
    CANCELLED: "neutral",
    EXPIRED: "neutral",
    REFUNDED: "neutral",
    PARTIALLY_REFUNDED: "neutral",
  },
  refund: {
    REQUESTED: "warning",
    APPROVED: "teal",
    REJECTED: "danger",
    PROCESSED: "success",
    FAILED: "danger",
  },
  payout: {
    REQUESTED: "warning",
    APPROVED: "teal",
    PROCESSING: "teal",
    PAID: "success",
    REJECTED: "danger",
    FAILED: "danger",
  },
  professional: {
    DRAFT: "neutral",
    PENDING_REVIEW: "warning",
    NEEDS_INFO: "warning",
    APPROVED: "success",
    REJECTED: "danger",
    SUSPENDED: "danger",
  },
  ticket: {
    OPEN: "warning",
    IN_PROGRESS: "teal",
    WAITING_CLIENT: "neutral",
    ESCALATED: "danger",
    RESOLVED: "success",
    CLOSED: "neutral",
  },
  prescription: {
    ISSUED: "success",
    CANCELLED: "neutral",
  },
  review: {
    PENDING: "warning",
    APPROVED: "success",
    REJECTED: "danger",
  },
  carePlan: {
    NO_FOLLOW_UP: "neutral",
    PROPOSED: "warning",
    CHANGES_REQUESTED: "warning",
    ACTIVE: "success",
    DECLINED: "danger",
    EXPIRED: "neutral",
    COMPLETED: "teal",
    ENDED: "neutral",
  },
  careItem: {
    PENDING: "neutral",
    DONE: "success",
    MISSED: "danger",
    CANCELLED: "neutral",
  },
} as const satisfies Record<string, Record<string, StatusTone>>;

export type StatusFamily = keyof typeof STATUS_TONES;

/** Colour for a status; unknown values are neutral rather than an error. */
export function statusTone(family: StatusFamily, status: string): StatusTone {
  return (STATUS_TONES[family] as Record<string, StatusTone>)[status] ?? "neutral";
}

/** i18n key for a status label. */
export const statusKey = (family: StatusFamily, status: string) => `statuses.${family}.${status}`;
