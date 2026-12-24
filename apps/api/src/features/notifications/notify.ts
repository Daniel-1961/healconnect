// Notification service (FR-22, Prompt 10). Channels: in-app, SMS, email, mobile push (Expo), web push.
// Every text comes from discreet templates (FR-16): no mention of mental health, diagnosis or specialty.
// The delivery log never stores SMS content.
import { formatEthiopian } from "@healconnect/shared";
import { UnrecoverableError } from "bullmq";
import { translate } from "@healconnect/shared/i18n";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import {
  clients,
  notificationDeliveries,
  notificationPreferences,
  notifications,
  pushTokens,
  users,
} from "../../db/schema";
import { enqueue } from "../../lib/queue";
import { logger } from "../../lib/logger";
import { config } from "../../config";
import { sendEmail } from "../../providers/email";
import { sendExpoPush, sendWebPush } from "../../providers/push";
import { getSmsProvider, SmsError } from "../../providers/sms";

export type NotifyEvent =
  | "booking_confirmed"
  | "booking_request"
  | "booking_new"
  | "hold_expiring"
  | "reminder_24h"
  | "reminder_1h"
  | "session_starting"
  | "rescheduled"
  | "cancelled"
  | "declined"
  | "refund_done"
  | "prescription_ready"
  | "follow_up_due"
  | "application_approved"
  | "application_rejected"
  | "application_needs_info"
  | "payout_paid"
  | "payout_failed"
  | "review_received"
  | "support_reply"
  | "sponsorship_approved"
  | "sponsorship_rejected"
  // Care plans: to the client
  | "care_plan_proposed"
  | "care_plan_reminder"
  | "care_plan_ended"
  | "care_item_due"
  | "care_item_overdue"
  // Care plans: to the professional
  | "care_plan_accepted"
  | "care_plan_changes_requested"
  | "care_plan_declined"
  | "care_plan_expired"
  | "care_item_missed"
  | "care_assessment_alert"
  // Documents: to the professional
  | "document_shared"
  | "opinion_requested"
  // Organizations: to the owner
  | "org_approved"
  | "org_needs_info"
  | "org_rejected"
  | "org_suspended"
  | "org_reactivated"
  | "org_manager_invite" // email only, rendered for someone without an account yet
  | "org_manager_joined"
  | "org_member_invited"
  | "org_member_joined"
  | "org_member_declined"
  | "org_member_left"
  | "org_member_removed"
  | "org_invoice_ready"
  | "org_invoice_due"
  | "org_invoice_overdue"
  | "org_invoice_paid"
  | "org_subscription_paused"
  // Organization bookings (stage O5): to the client
  | "org_booking_confirmed"
  | "org_pro_assigned"
  | "org_pro_changed"
  // to the owner and managers
  | "org_booking_to_assign"
  | "org_booking_auto_confirmed"
  | "org_booking_cancelled"
  | "org_booking_moved"
  // to members
  | "org_session_assigned"
  | "org_session_unassigned"
  // Organization reviews (stage O6): to the owner and managers
  | "org_review_received";

// Sent even in quiet hours: about a session happening now, or a client's safety.
const URGENT: NotifyEvent[] = ["reminder_1h", "session_starting", "hold_expiring", "care_assessment_alert"];
// Too small for SMS: in-app (and push) only.
const IN_APP_ONLY: NotifyEvent[] = [
  "hold_expiring",
  "review_received",
  "document_shared",
  "org_review_received",
];

export interface NotifyVars {
  at?: Date; // appointment time: formatted in the user's time zone (+ Addis time for the diaspora, FR-26)
  amount?: string;
  date?: Date;
  name?: string; // an organization or a person, as the event's text says
}

const localeTag = (l: string) => (l === "am" ? "am-ET" : l === "om" ? "om-ET" : "en-US");

export function formatVars(vars: NotifyVars, language: string, timezone: string): Record<string, string> {
  const out: Record<string, string> = {};
  const tag = localeTag(language);
  const d = vars.at ?? vars.date;
  if (d) {
    out.time = new Intl.DateTimeFormat(tag, {
      timeZone: timezone,
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
    const greg = new Intl.DateTimeFormat(tag, {
      timeZone: timezone,
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(d);
    out.date =
      timezone === "Africa/Addis_Ababa"
        ? `${greg} (${formatEthiopian(d, language as "en" | "am" | "om")})`
        : greg;
    if (timezone !== "Africa/Addis_Ababa" && vars.at) {
      const addis = new Intl.DateTimeFormat(tag, {
        timeZone: "Africa/Addis_Ababa",
        hour: "numeric",
        minute: "2-digit",
      }).format(d);
      out.time = `${out.time} (${addis} Addis)`;
    }
  }
  if (vars.amount) out.amount = vars.amount;
  if (vars.name) out.name = vars.name;
  return out;
}

export function render(event: NotifyEvent, language: string, vars: Record<string, string>) {
  return {
    title: translate(language, `notify.${event}.title`, vars),
    body: translate(language, `notify.${event}.body`, vars),
  };
}

function inQuietHours(
  timezone: string,
  start?: string | null,
  end?: string | null,
  now = new Date(),
): Date | null {
  if (!start || !end) return null;
  const hm = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
  const inside = start < end ? hm >= start && hm < end : hm >= start || hm < end;
  if (!inside) return null;
  // Minutes until quiet hours end
  const toMin = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5));
  let diff = toMin(end) - toMin(hm);
  if (diff <= 0) diff += 1440;
  return new Date(now.getTime() + diff * 60_000);
}

export async function notify(
  userId: string,
  event: NotifyEvent,
  vars: NotifyVars = {},
  link?: string,
): Promise<void> {
  try {
    const [u] = await db
      .select({
        id: users.id,
        language: users.language,
        phone: users.phone,
        email: users.email,
        timezone: clients.timezone,
        isActive: users.isActive,
      })
      .from(users)
      .leftJoin(clients, eq(clients.userId, users.id))
      .where(eq(users.id, userId));
    if (!u || !u.isActive) return;
    const tz = u.timezone ?? "Africa/Addis_Ababa";
    const { title, body } = render(event, u.language, formatVars(vars, u.language, tz));
    await db.insert(notifications).values({ userId, event, title, body, link: link ?? null });

    const [prefs] = await db
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId));
    const p = prefs ?? { sms: true, email: true, push: true, quietStart: null, quietEnd: null };
    const delayUntil = URGENT.includes(event) ? null : inQuietHours(tz, p.quietStart, p.quietEnd);
    const tokens = p.push ? await db.select().from(pushTokens).where(eq(pushTokens.userId, userId)) : [];

    const channels: ("SMS" | "EMAIL" | "MOBILE_PUSH" | "WEB_PUSH")[] = [];
    if (!IN_APP_ONLY.includes(event) && p.sms && u.phone) channels.push("SMS");
    if (!IN_APP_ONLY.includes(event) && p.email && u.email) channels.push("EMAIL");
    if (tokens.some((t) => t.platform === "expo")) channels.push("MOBILE_PUSH");
    if (tokens.some((t) => t.platform === "web")) channels.push("WEB_PUSH");

    for (const channel of channels) {
      const [row] = await db
        .insert(notificationDeliveries)
        .values({ userId, channel, event, provider: channel === "SMS" ? getSmsProvider().name : null })
        .returning();
      const job = { deliveryId: row!.id, userId, channel, title, body, link: link ?? null };
      if (config.DISABLE_QUEUES) await deliver(job);
      else await enqueue("deliver", job, { runAt: delayUntil ?? undefined, jobId: `deliver-${row!.id}` });
    }
  } catch (err) {
    // Notifications must never break the main action.
    logger.error({ err: (err as Error).message, event }, "notify failed");
  }
}

/** Job handler: send one message on one channel and log the result (no SMS content in the log). */
export async function deliver(job: Record<string, unknown>): Promise<void> {
  const { deliveryId, userId, channel, title, body, link } = job as {
    deliveryId: string;
    userId: string;
    channel: string;
    title: string;
    body: string;
    link: string | null;
  };
  const [u] = await db
    .select({ phone: users.phone, email: users.email })
    .from(users)
    .where(eq(users.id, userId));
  const [row] = await db
    .select()
    .from(notificationDeliveries)
    .where(eq(notificationDeliveries.id, deliveryId));
  if (!row || row.status === "SENT") return;
  try {
    if (channel === "SMS" && u?.phone) await getSmsProvider().send(u.phone, body);
    else if (channel === "EMAIL" && u?.email)
      await sendEmail(
        u.email,
        title,
        `${body}\n\n${link ? config.WEB_URL + link : config.WEB_URL}\n\nHealConnect`,
      );
    else if (channel === "MOBILE_PUSH") {
      const tokens = (await db.select().from(pushTokens).where(eq(pushTokens.userId, userId)))
        .filter((t) => t.platform === "expo")
        .map((t) => t.token);
      await sendExpoPush(tokens, title, body, { link });
    } else if (channel === "WEB_PUSH") await sendWebPush([], title, body);
    else {
      await db
        .update(notificationDeliveries)
        .set({ status: "SKIPPED", attempts: row.attempts + 1 })
        .where(eq(notificationDeliveries.id, deliveryId));
      return;
    }
    await db
      .update(notificationDeliveries)
      .set({ status: "SENT", attempts: row.attempts + 1 })
      .where(eq(notificationDeliveries.id, deliveryId));
  } catch (err) {
    await db
      .update(notificationDeliveries)
      .set({ status: "FAILED", attempts: row.attempts + 1, error: (err as Error).message.slice(0, 200) })
      .where(eq(notificationDeliveries.id, deliveryId));
    // A bad number, no SMS balance or a refused key will not get better in a few minutes: no retries
    if (err instanceof SmsError && !err.retryable) throw new UnrecoverableError(err.message);
    throw err; // BullMQ retries with backoff
  }
}
